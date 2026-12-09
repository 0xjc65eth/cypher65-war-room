"""
CYPHER65 // Dashboard API routes
=================================
Flask Blueprint for monitoring and analytics endpoints.
Fase 6: migrated from app.py — registered in app.py.

Routes served by this blueprint (all under /api):
  /snapshot, /history, /diff_events, /leaderboard, /share_timeline,
  /event_stats, /halving, /mempool_fees, /profitability, /network_share,
  /milestones, /workers, /monte_carlo, /proximity

Alerts (/api/alerts) are owned by routes/alerts_routes.py (alerts_bp).
"""

import json
import random
import time
import logging
from functools import wraps

from flask import Blueprint, jsonify, request

import config
import services.state as state
from services.db import get_db
from services.licensing import pro_required
from services.snapshot_enrichment import build_operations_overview, enrich_snapshot
from services.sli import sli as _sli  # Issue #206: SLIs de completude de dados
from helpers import coerce_ts, fmt_diff
from services.tenant import get_tenant_id, require_tenant

log = logging.getLogger("cypher65.dashboard")

dashboard_bp = Blueprint("dashboard", __name__, url_prefix="/api")


# Snapshot keys any tenant may see: public network context plus its own
# (registry-filtered) fleet. Everything else in the poll snapshot is the
# operator's wallet/account telemetry.
PUBLIC_SNAPSHOT_KEYS = frozenset(
    {
        "ts",
        "pool",
        "network",
        "btc_price",
        "mempool_fees",
        "halving",
        "axe_fleet",
        "market_data",
        "market_highlights",
        "health",
    }
)


def public_snapshot_view(snap: dict) -> dict:
    """The part of a poll snapshot that is not operator-private."""
    return {
        key: value for key, value in (snap or {}).items() if key in PUBLIC_SNAPSHOT_KEYS
    }


def _operator_only(view):
    """Fail closed for legacy tables that do not carry tenant_id."""

    @wraps(view)
    def wrapped(*args, **kwargs):
        if (get_tenant_id() or "default") != "default":
            return (
                jsonify(
                    {
                        "error": "forbidden",
                        "code": "OPERATOR_SCOPED_DATA",
                        "detail": "this telemetry is not tenant-partitioned",
                    }
                ),
                403,
            )
        return view(*args, **kwargs)

    return wrapped


def _tenant_active_alerts(tenant_id: str, limit: int = 12) -> list:
    """Active alerts of one tenant, newest first ([] on read failure)."""
    try:
        conn = get_db()
        rows = conn.execute(
            "SELECT id, ts, severity, category, message, device_id, alert_type FROM alerts "
            "WHERE active=1 AND tenant_id=? ORDER BY ts DESC LIMIT ?",
            (tenant_id, limit),
        ).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    except Exception as e:
        logging.getLogger(__name__).warning(
            "[snapshot] tenant alerts read failed: %s", e
        )
        return []


@dashboard_bp.route("/snapshot")
@require_tenant
def api_snapshot(tenant_id: str = ""):
    """Full dashboard snapshot enriched with market highlights, auto-pilot,
    command center, block-hunt and affiliate links.

    Uses the shared enrich_snapshot() from services/snapshot_enrichment.py —
    identical payload to the previous app.py version (Fase 6 · PR2). The
    axe_registry=None path skips tenant-scoping for unauthenticated access;
    for open self-host mode (default tenant) this preserves the current
    behaviour.
    """
    snap = enrich_snapshot(state.latest_snapshot, axe_registry=None)
    if (tenant_id or "default") != "default":
        # The poll-loop wallet/account payload is operator-global. Named
        # tenants get public network context plus only their filtered fleet;
        # their wallet telemetry lives behind /api/session-snapshot.
        #
        # `pool_detection`/`pool_worker` are deliberately NOT in this set
        # (Issue #576): they are built from the OPERATOR's fleet telemetry and
        # the operator's wallet, so serving them here would hand a named tenant
        # the pool, host and hashrate of the instance owner's ASICs. A named
        # tenant gets its own detection through /api/session-snapshot, which
        # runs _build_snapshot with that tenant's id (fail-closed by omission).
        snap = {
            key: value for key, value in snap.items() if key in PUBLIC_SNAPSHOT_KEYS
        }
        # The tenant's own active alerts (fleet alerts are tenant-scoped).
        snap["alerts_recent"] = _tenant_active_alerts(tenant_id)
        snap["tenant_scope"] = tenant_id
        snap["data_scope"] = "global_public+tenant_fleet"
    # Issue #206: SLI de frescura do market — uma amostra por ciclo (age do
    # market_data < 5min). Completude rentals é amostrada em /api/rentals;
    # ambos convergem em health.sli (targets + status + breach). Sentinel
    # policy (#203): updated_at ausente → None → amostra não-fresca, nunca
    # epoch-0.
    _sli.record_market(coerce_ts((snap.get("market_data") or {}).get("updated_at")))
    snap.setdefault("health", {})["sli"] = _sli.summary()
    # Compose evidence only after tenant filtering: this summary must never
    # reintroduce operator-private worker or economics data for named tenants.
    snap["operations_overview"] = build_operations_overview(snap)
    return jsonify(snap)


@dashboard_bp.route("/history")
@_operator_only
def api_history():
    metric = request.args.get("metric", "worker_hashrate")
    rng = request.args.get("range", "24h")
    now = int(time.time())
    span = {
        "15m": 900,
        "1h": 3600,
        "6h": 6 * 3600,
        "24h": 86400,
        "7d": 7 * 86400,
        "30d": 30 * 86400,
        "all": 10**10,
    }.get(rng, 86400)
    since = now - span
    allowed = {
        "worker_hashrate",
        "pool_hashrate",
        "pool_work_since_last_block",
        "account_total_diff",
        "leaderboard_combined_score",
        "network_difficulty",
        "network_hashrate",
        "btc_usd",
        "worker_best_diff",
    }
    if metric not in allowed:
        return jsonify({"error": f"invalid metric {metric}"}), 400
    # Contract parity with the pre-migration app.py route: the payload key
    # is "rows" (NOT "history") — preserved so existing clients keep working.
    # Optional limit/offset (Issue #539): omit both → full window (charts).
    paginated = not (
        request.args.get("limit") is None and request.args.get("offset") is None
    )
    try:
        limit = min(int(request.args.get("limit") or 50), 500)
    except (TypeError, ValueError):
        limit = 50
    limit = max(1, limit)
    try:
        offset = max(int(request.args.get("offset") or 0), 0)
    except (TypeError, ValueError):
        offset = 0
    conn = get_db()
    c = conn.cursor()
    # bandit B608 false positive: metric is validated against the allow-list
    # above before it is interpolated as a column identifier.
    base_sql = f"FROM snapshots WHERE ts >= ? AND {metric} IS NOT NULL"  # nosec B608
    if not paginated:
        c.execute(
            f"SELECT ts, {metric} {base_sql} ORDER BY ts ASC", (since,)
        )  # nosec B608
        rows = [{"ts": row["ts"], "value": row[metric]} for row in c.fetchall()]
        conn.close()
        return jsonify({"metric": metric, "rows": rows, "range": rng})

    c.execute(f"SELECT COUNT(*) AS total {base_sql}", (since,))  # nosec B608
    total = int(c.fetchone()["total"])
    c.execute(
        f"SELECT ts, {metric} {base_sql} ORDER BY ts ASC LIMIT ? OFFSET ?",  # nosec B608
        (since, limit, offset),
    )
    page = [{"ts": row["ts"], "value": row[metric]} for row in c.fetchall()]
    conn.close()
    return jsonify(
        {
            "metric": metric,
            "rows": page,
            "range": rng,
            "offset": offset,
            "limit": limit,
            "total": total,
            "has_more": offset + len(page) < total,
        }
    )


@dashboard_bp.route("/diff_events")
@_operator_only
def api_diff_events():
    only_mine = request.args.get("mine", "0") == "1"
    limit = int(request.args.get("limit", 30))
    conn = get_db()
    c = conn.cursor()
    if only_mine:
        c.execute(
            "SELECT * FROM highest_diff_events WHERE is_mine=1 ORDER BY block_height DESC LIMIT ?",
            (limit,),
        )
    else:
        c.execute(
            "SELECT * FROM highest_diff_events ORDER BY block_height DESC LIMIT ?",
            (limit,),
        )
    rows = [dict(r) for r in c.fetchall()]
    conn.close()
    return jsonify({"events": rows})


@dashboard_bp.route("/leaderboard")
@_operator_only
def api_leaderboard():
    try:
        # Preserve the pre-pagination contract: no query returned the top 30.
        limit = min(int(request.args.get("limit") or 30), 100)
    except (TypeError, ValueError):
        limit = 30
    limit = max(1, limit)
    try:
        offset = max(int(request.args.get("offset") or 0), 0)
    except (TypeError, ValueError):
        offset = 0
    rows = list(getattr(state, "leaderboard_rows", None) or [])
    if not rows:
        rows = list(state.latest_snapshot.get("leaderboard_table_top_30") or [])
    page = rows[offset : offset + limit]
    me = (
        state.latest_snapshot.get("btc_address")
        or state.latest_snapshot.get("address")
        or config.BTC_ADDRESS
    )
    enriched = []
    for entry in page:
        if isinstance(entry, dict):
            entry_copy = dict(entry)
            entry_copy["is_me"] = entry_copy.get("address") == me
            enriched.append(entry_copy)
    return jsonify(
        {
            "entries": enriched,
            "offset": offset,
            "limit": limit,
            "count": len(enriched),
            "total": state.latest_snapshot.get("leaderboard_total", len(rows)),
            "has_more": offset + limit < len(rows),
            "stale_after_s": config.POLL_INTERVAL,
        }
    )


@dashboard_bp.route("/share_timeline")
@_operator_only
def api_share_timeline():
    """Return recent share-timeline events. Newest first."""
    try:
        limit = max(1, min(int(request.args.get("limit", 80)), 500))
        event_type = request.args.get("type")
        conn = get_db()
        c = conn.cursor()
        if event_type:
            c.execute(
                "SELECT * FROM share_timeline WHERE event_type=? ORDER BY id DESC LIMIT ?",
                (event_type, limit),
            )
        else:
            c.execute(
                "SELECT * FROM share_timeline ORDER BY id DESC LIMIT ?",
                (limit,),
            )
        rows = [dict(r) for r in c.fetchall()]
        conn.close()
        for r in rows:
            try:
                if r.get("meta"):
                    r["meta"] = json.loads(r["meta"])
            except Exception as e:
                # Issue #205: a corrupt meta cell must never surface as a raw
                # string — degrade to null (the event still renders) and log
                # loudly (Issue #202: never silent).
                r["meta"] = None
                log.warning("[events] meta JSON corrupt (id=%s): %s", r.get("id"), e)
        return jsonify({"events": rows, "count": len(rows)})
    except Exception as e:
        return jsonify({"error": str(e), "events": []}), 500


@dashboard_bp.route("/event_stats")
@_operator_only
def api_event_stats():
    snap = dict(state.latest_snapshot.get("event_stats") or {})
    snap["server_now"] = int(time.time())
    snap["poll_age_s"] = (
        snap["server_now"] - (state.latest_snapshot.get("ts") or 0)
        if state.latest_snapshot.get("ts")
        else None
    )
    return jsonify(snap)


@dashboard_bp.route("/halving")
def api_halving():
    return jsonify(state.latest_snapshot.get("halving") or {})


@dashboard_bp.route("/mempool_fees")
def api_mempool_fees():
    return jsonify(state.latest_snapshot.get("mempool_fees") or {})


@dashboard_bp.route("/profitability")
@_operator_only
def api_profitability():
    from services.settings import load_settings

    p = dict(state.latest_snapshot.get("profitability") or {})
    p["active_currency"] = load_settings().get("active_currency", "USD")
    return jsonify(p)


@dashboard_bp.route("/network_share")
@_operator_only
def api_network_share():
    return jsonify(state.latest_snapshot.get("network_share_gauge") or {})


@dashboard_bp.route("/milestones")
@_operator_only
def api_milestones():
    return jsonify({"milestones": state.latest_snapshot.get("milestones") or []})


@dashboard_bp.route("/workers")
@_operator_only
def api_workers():
    """Return all workers from the connected wallet's workerData."""
    return jsonify({"workers": state.latest_snapshot.get("all_workers") or []})


@dashboard_bp.route("/monte_carlo")
@_operator_only
@pro_required
def api_monte_carlo():
    """Monte Carlo simulation engine.
    Accepts ?hours=N (default 24) and ?runs=N (default 10000).
    Simulates block-finding probability over the specified period using
    the current worker hashrate and network difficulty.
    Returns: distribution of blocks found across N runs, percentiles,
    and key probability stats. All clearly labeled as SIMULATED."""
    hours = request.args.get("hours", 24, type=int)
    runs = request.args.get("runs", 10000, type=int)
    # Clamp params
    hours = max(1, min(hours, 8760))  # 1h .. 1year
    runs = max(100, min(runs, 100000))

    worker = state.latest_snapshot.get("worker") or {}
    net_diff = (state.latest_snapshot.get("network") or {}).get("difficulty")
    cur_hr = float(worker.get("hashrate") or 0)

    if not cur_hr or not net_diff:
        return jsonify({"error": "insufficient data", "status": "SIMULATED"})

    # Expected blocks in period: hashrate / (difficulty * 2^32) * seconds
    hashes_per_block = float(net_diff) * (2**32)
    seconds = hours * 3600.0
    expected_blocks = cur_hr * seconds / hashes_per_block

    # Monte Carlo: Poisson process for block finding
    distribution = [0] * (min(int(expected_blocks * 5) + 5, 5000))
    for _ in range(runs):
        blocks = 0
        t = 0.0
        rate = cur_hr / hashes_per_block  # blocks per second
        while t < seconds:
            t += random.expovariate(rate)
            if t < seconds:
                blocks += 1
        if blocks >= len(distribution):
            distribution.extend([0] * (blocks - len(distribution) + 10))
        distribution[blocks] += 1

    # Compute median and p90
    cum = 0
    median_blocks = 0
    p90_blocks = 0
    for k, count in enumerate(distribution):
        cum += count
        if cum >= runs / 2 and median_blocks == 0 and k > 0:
            median_blocks = k
        if cum >= runs * 0.9 and p90_blocks == 0:
            p90_blocks = k
        if median_blocks and p90_blocks:
            break
    if median_blocks == 0:
        median_blocks = 0
    if p90_blocks == 0:
        p90_blocks = len(distribution) - 1 if distribution else 0

    # Build result
    dist_pct = []
    cumulative = 0.0
    for k, count in enumerate(distribution):
        if count > 0 or k <= int(expected_blocks) + 2:
            pct = round(count / runs * 100, 4)
            cumulative += pct
            dist_pct.append(
                {
                    "blocks": k,
                    "count": count,
                    "pct": pct,
                    "cumulative_pct": round(cumulative, 4),
                    "bar": "█" * max(1, int(pct * 2)),
                }
            )

    p_zero = distribution[0] / runs * 100 if len(distribution) > 0 else 100.0

    return jsonify(
        {
            "status": "SIMULATED",
            "params": {"hours": hours, "runs": runs},
            "inputs": {
                "worker_hashrate_hs": cur_hr,
                "worker_hashrate_ths": round(cur_hr / 1e12, 2),
                "network_difficulty": net_diff,
                "network_difficulty_str": fmt_diff(net_diff),
            },
            "results": {
                "expected_blocks": round(expected_blocks, 6),
                "expected_blocks_str": f"{expected_blocks:.6f}",
                "p_zero_blocks_pct": round(p_zero, 4),
                "p_at_least_one_block_pct": round(100 - p_zero, 4),
                "median_blocks": median_blocks,
                "p90_blocks": p90_blocks,
                "distribution": dist_pct[:20],  # top 20 outcomes
            },
            "disclaimer": "MONTE CARLO SIMULATION — results are statistical estimates based on current hashrate and difficulty. Actual mining outcomes are governed by random chance and may differ significantly.",
        }
    )


@dashboard_bp.route("/proximity")
# Paywall first: the deploy check expects 402 from a caller without a key.
@pro_required
@_operator_only
def api_proximity():
    """Returns the current proximity meter payload PLUS a 24h history slice
    for the front-end mini-chart. History is read from the proximity_history
    DB table (sampled once per minute by poll_once)."""
    base = dict(state.latest_snapshot.get("proximity") or {})
    history_24h = []
    try:
        conn = get_db()
        c = conn.cursor()
        cutoff = int(time.time()) - 86400
        c.execute(
            "SELECT ts, best_diff, all_time_best_diff, network_difficulty, "
            "worker_hashrate, pct_of_network, hot_streak "
            "FROM proximity_history WHERE ts >= ? ORDER BY ts ASC",
            (cutoff,),
        )
        for r in c.fetchall():
            history_24h.append(
                {
                    "ts": r["ts"],
                    "best_diff_raw": r["best_diff"],
                    "all_time_best_diff_raw": r["all_time_best_diff"],
                    "network_difficulty_raw": r["network_difficulty"],
                    "worker_hashrate": r["worker_hashrate"],
                    "pct_of_network": r["pct_of_network"],
                    "hot_streak": bool(r["hot_streak"]),
                }
            )
        conn.close()
    except Exception as e:
        log.warning("[api/proximity history] error: %s", e)
    base["history_24h"] = history_24h
    base["history_count"] = len(history_24h)
    return jsonify(base)
