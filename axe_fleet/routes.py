"""
CYPHER65 // AXE FLEET — Flask API Routes
==========================================
Blueprint for /api/axe-fleet/* endpoints.
Registered in app.py with minimal integration.

Endpoints:
  GET    /api/axe-fleet/devices          — list all devices
  POST   /api/axe-fleet/devices          — add a new device
  GET    /api/axe-fleet/devices/removed  — list tombstoned devices
  POST   /api/axe-fleet/devices/restore  — clear a tombstone (operator intent)
  DELETE /api/axe-fleet/devices/<id>     — remove a device
  GET    /api/axe-fleet/devices/<id>     — get device detail + telemetry
  POST   /api/axe-fleet/devices/<id>/refresh — re-detect capabilities
  POST   /api/axe-fleet/devices/<id>/restart  — restart device
  POST   /api/axe-fleet/devices/<id>/identify — identify device
  POST   /api/axe-fleet/devices/<id>/config   — update device settings
  GET    /api/axe-fleet/summary          — fleet-wide summary stats
  GET    /api/axe-fleet/health           — fleet-wide health stats
"""

import ipaddress
import json
import logging
import math
import os
import re
import socket
import sqlite3
import threading
import time
import uuid
from functools import wraps

from flask import Blueprint, jsonify, request, session, send_file

from services.command_confirmation import (
    consume_confirmation,
    issue_confirmation,
    requires_confirmation,
)
from services.observability import (
    emit_event,
    get_request_id,
    new_request_id,
    set_request_id,
    clear_request_id,
)
from services.tenant import (
    auth_configured,
    get_tenant_id as _get_tenant_id,
    require_tenant,
    role_required as _role_required,
    can_add_worker as _can_add_worker,
    get_tenant_plan as _get_tenant_plan,
    log_audit as _log_audit,
)

from core.models.device import Device, DeviceStatus, device_status_is_online
from core.safety.safety_engine import SafetyEngine

from .connector import AxeOSConnector, AxeOSConnectorError
from .models import (
    infer_capabilities,
    STATUS_PAUSED,
    derive_device_status,
    validate_agent_telemetry,
)
from .registry import (
    DeviceRegistry,
    TelemetryIdempotencyConflict,
    DeviceIdentityConflict,
    DeviceRemoved,
    normalize_device_mac,
)

log = logging.getLogger("cypher65.axe.routes")

# Registry is injected by app.py after creation
_registry = None
_safety_engine = SafetyEngine()


def init_routes(registry: DeviceRegistry):
    """Inject the DeviceRegistry instance. Called from app.py."""
    global _registry
    _registry = registry


def _safe_telemetry_quarantines(tenant_id: str) -> dict:
    """Read quarantine metadata when the injected registry supports it."""
    getter = getattr(_registry, "get_telemetry_quarantines", None)
    if not callable(getter):
        return {}
    quarantines = getter(tenant_id=tenant_id)
    return quarantines if isinstance(quarantines, dict) else {}


axe_fleet_bp = Blueprint("axe_fleet", __name__)


# ── Telemetry trust helpers (FLEET audit hardening) ─────────────────────
# Legacy rows written before the poll fix may be bare {"device_id": ...}
# stubs. Only payloads containing hashrate_hs are trusted; anything else is
# treated as empty so the UI never shows zeroed fake data.


def _is_trusted_payload(payload) -> bool:
    """True only for well-formed telemetry dicts with a real hashrate reading.

    Empty heartbeats ``{}`` and rows that omit hashrate_hs are presence, not
    health. ``hashrate_hs: 0`` is trusted (verified idle). ``None`` is not.
    """
    return isinstance(payload, dict) and payload.get("hashrate_hs") is not None


def _caps_supported_commands(caps) -> list:
    """Flatten a capabilities dict into the supported-command ARRAY shape
    every consumer expects (fleet_health, fleet_summary, the FLEET COMMAND
    CENTER's buildCommandCenterRows — all render command buttons off this
    list). A raw dict fails Array.isArray() in the JS and drops the device
    into READ-ONLY; a list passes through (older serializers); junk → []
    (the honest 'no commands' state)."""
    if isinstance(caps, dict):
        return [k for k, v in caps.items() if v is True]
    if isinstance(caps, list):
        return [c for c in caps if isinstance(c, str)]
    return []


def _latest_telemetry(tel_raw) -> dict:
    """Return the newest trusted telemetry payload, skipping heartbeats.

    An empty ``{}`` push is the latest *row* but not a measurement — walking
    back keeps shares/hashrate on the Fleet UI after one failed poll.
    """
    if not tel_raw:
        return {}
    for row in tel_raw:
        if not isinstance(row, dict):
            continue
        payload = row.get("payload")
        if _is_trusted_payload(payload):
            return payload
    return {}


def _nonnegative_finite_int(value) -> int:
    """Normalize an untrusted telemetry number without propagating NaN/Inf.

    Firmware payloads are external input. A malformed hashrate must degrade
    to the honest unavailable/zero state instead of crashing the fleet health
    endpoint or poisoning its aggregates.
    """
    if isinstance(value, bool):
        return 0
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return 0
    if not math.isfinite(number) or number <= 0:
        return 0
    return int(number)


def _valid_telemetry_ts(value):
    """Return a positive measurement timestamp, otherwise None.

    A serializer must not replace an absent timestamp with request time;
    doing that makes missing telemetry look freshly collected.
    """
    if isinstance(value, bool):
        return None
    try:
        timestamp = int(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return timestamp if timestamp > 0 else None


_FLEET_STATUS_TO_CORE = {
    "ONLINE": DeviceStatus.ONLINE,
    "HASHING": DeviceStatus.ONLINE,
    "IDLE": DeviceStatus.ONLINE,
    "WARNING": DeviceStatus.WARNING,
    "PAUSED": DeviceStatus.WARNING,
    "OFFLINE": DeviceStatus.OFFLINE,
    "CRITICAL": DeviceStatus.CRITICAL,
    "ERROR": DeviceStatus.CRITICAL,
}


def _fleet_device_for_safety(device: dict, tenant_id: str = "") -> Device:
    """Bridge an axe-fleet dict + latest telemetry into a core Device."""
    tel = {}
    device_id = str(device.get("id") or "")
    if _registry is not None and device_id:
        tel = _latest_telemetry(
            _registry.get_recent_telemetry(device_id, limit=1, tenant_id=tenant_id)
        )
    if not tel:
        try:
            import services.state as _shared_state

            cached = _shared_state.axe_telemetry_cache.get(device_id)
            if isinstance(cached, dict) and _is_trusted_payload(cached):
                tel = cached
        except Exception as exc:
            log.warning("[axe] safety telemetry cache miss for %s: %s", device_id, exc)
    sample = dict(tel) if isinstance(tel, dict) else {}
    sample.setdefault("hashrate", sample.get("hashrate_hs"))
    sample.setdefault("accepted_shares", sample.get("shares_accepted"))
    sample.setdefault("rejected_shares", sample.get("shares_rejected"))
    sample.setdefault("stale_shares", sample.get("shares_stale"))
    if sample.get("temperature") is None:
        sample["temperature"] = sample.get("temp_asic") or sample.get("temp")
    status_key = str(device.get("status") or "").upper()
    core_device = Device(
        id=device_id,
        name=str(device.get("name") or device_id),
        model=str(device.get("model") or ""),
        firmware=str(device.get("firmware") or ""),
        ip=device.get("ip_address"),
        hostname=device.get("hostname"),
        status=_FLEET_STATUS_TO_CORE.get(status_key, DeviceStatus.OFFLINE),
    )
    if sample and ("hashrate_hs" in sample or "hashrate" in sample):
        core_device.current_telemetry = sample
    return core_device


def _safety_block_response(device_id: str, command: str, tenant_id: str, reason: str):
    _log_audit(
        tenant_id,
        "fleet.command_blocked",
        target=device_id,
        details={"command": command, "reason": reason},
    )
    return (
        jsonify(
            {
                "success": False,
                "error": reason,
                "code": "SAFETY_ENGINE_BLOCKED",
                "read_only": True,
            }
        ),
        403,
    )


def _mark_cache_status(device_id: str, tenant_id: str) -> None:
    """Publish committed command state through the telemetry cache boundary.

    Best-effort UI refresh, without inventing a telemetry sample or device ACK.
    Reading after the shared publisher lock prevents a delayed telemetry callback
    from undoing this command's status in the snapshot cache (Issue #814).
    """
    try:
        if _registry is not None:
            _registry.publish_device_state(device_id, tenant_id)
    except Exception as exc:
        log.warning("[axe] cache status mark failed for %s: %s", device_id, exc)


# Per-IP latency probe cache (FLEET audit). Probing every reachable device
# synchronously per /health call would block the endpoint for large fleets
# (N × timeout worst case). A short TTL keeps PING fresh while capping the
# probe cost to one pass per IP per window.
_latency_cache: dict = {}
_latency_cache_lock = threading.Lock()
_LATENCY_TTL = 30  # seconds
# Long-running servers could otherwise grow one entry per unique IP forever
# (a NAT/scan re-assigning IPs, churned device list, etc.). The cap is
# enforced with TTL-first eviction: expired entries (older than the TTL) are
# swept before the cap applies, and only if the cache is STILL over the cap
# are the oldest fresh entries dropped (FIFO by probe timestamp). A full
# clear is never used, so live miner PINGs survive a burst of new IPs.
_LATENCY_CACHE_MAX = 500


def _cache_latency_ms(ip: str, elapsed: int) -> None:
    """Store a successful probe in the latency cache under lock.

    Enforces _LATENCY_CACHE_MAX with TTL-first eviction: entries older than
    _LATENCY_TTL are removed first (fresh entries preserved), then — only if
    the cache is still over the cap — the oldest entries by probe timestamp
    are dropped (FIFO). Never a full clear. Never raises: the probe is
    best-effort and must stay on the hot path of /health.
    """
    try:
        with _latency_cache_lock:
            now = time.time()
            # 1) TTL sweep: drop stale entries, keep fresh ones.
            stale = [
                k
                for k, v in _latency_cache.items()
                if now - v.get("ts", 0) >= _LATENCY_TTL
            ]
            for k in stale:
                del _latency_cache[k]
            # 2) Cap fallback: evict the oldest fresh entries (FIFO by ts)
            #    until the new entry fits — never wipe the whole cache.
            over = len(_latency_cache) - _LATENCY_CACHE_MAX + 1
            if over > 0:
                oldest = sorted(
                    _latency_cache, key=lambda k: _latency_cache[k].get("ts", 0)
                )[:over]
                for k in oldest:
                    del _latency_cache[k]
            _latency_cache[ip] = {"ms": elapsed, "ts": now}
    except Exception:
        pass


def _probe_miner_latency_ms(ip: str = "", timeout: float = 0.75) -> int | None:
    """Measure reachability latency to a miner's HTTP API (port 80).

    Returns the TCP connect round-trip in milliseconds (cached for 30s per
    IP), or None when the probe fails/times out (never raises). The fleet
    card renders PING from this value; a dead device honestly reports '—'.
    """
    if not ip:
        return None
    now = time.time()
    try:
        with _latency_cache_lock:
            hit = _latency_cache.get(ip)
            if hit and now - hit["ts"] < _LATENCY_TTL:
                return hit["ms"]
    except Exception:
        pass
    try:
        t0 = now
        with socket.create_connection((ip, 80), timeout=timeout):
            # round() not int() — float deltas like 44.999…ms are 45ms.
            elapsed = round((time.time() - t0) * 1000)
    except OSError:
        elapsed = None  # socket.timeout subclasses OSError in py3.10+
    # Only cache SUCCESSFUL probes — a dead miner that recovers must be
    # detected on the next poll, and a cached None would keep the card at
    # '—' for up to the TTL. Failed probes are cheap anyway (fast refusal).
    if elapsed is not None:
        _cache_latency_ms(ip, elapsed)
    return elapsed


def _device_advice(status: str, tel: dict, latency_ms: int | None = None) -> list:
    """Rule-based per-device advice derived from telemetry.

    Returns a list of actionable recommendations (empty when the miner is
    healthy). Pure function — unit-testable without I/O.
    """
    advice = []
    # Normalize case like device_status_is_online — axe_fleet stores uppercase
    # STATUS_* today, but a lowercase status must not silently change advice.
    status = str(status or "").upper()
    # Non-reachable statuses short-circuit: a paused/errored miner isn't
    # broken-in-a-way-telemetry-can-explain, so don't emit misleading
    # "hashrate zero" advice. A missing status defaults to offline.
    if not status:
        advice.append("device offline — checar energia/rede")
        return advice
    if status in ("OFFLINE", "ERROR", "CRITICAL", "MAINTENANCE"):
        advice.append("device " + status.lower() + " — checar energia/rede")
        return advice
    if status == "PAUSED":
        advice.append("device pausado — miner não está hasheando")
        return advice

    temp = tel.get("temperature")
    if temp is not None and temp >= 80:
        advice.append("temp ≥80°C — melhorar ventilação ou reduzir overclock")
    chip = tel.get("chip_temp") or tel.get("temp_asic")
    if chip is not None and chip >= 85:
        advice.append("chip ≥85°C — considerar undervolt/reduzir freq")
    hw = tel.get("hw_error_pct")
    if hw is not None and hw >= 5:
        advice.append("HW errors ≥5% — reduzir frequência/voltagem")
    accepted = tel.get("shares_accepted") or 0
    stale = tel.get("shares_stale") or 0
    if accepted + stale > 0 and (stale / (accepted + stale)) > 0.01:
        advice.append("stale shares >1% — latência de rede, usar cabo/QoS no stratum")
    if latency_ms is not None and latency_ms > 150:
        advice.append("ping alto (>150ms) — usar Ethernet/QoS no stratum")
    rssi = tel.get("wifi_rssi")
    if rssi is not None and rssi <= -75:
        advice.append("Wi-Fi fraco (≤-75dBm) — usar cabo de rede")
    hr = _nonnegative_finite_int(tel.get("hashrate_hs"))
    if hr == 0 and status in ("ONLINE", "WARNING", "HASHING"):
        advice.append("hashrate zero — checar conexão stratum/pool")
    return advice


# ── Device management ──────────────────────────────────────────────────


@axe_fleet_bp.route("/devices", methods=["GET"])
@require_tenant
@_role_required("viewer")
def list_devices(tenant_id: str = ""):
    """List all registered AxeOS devices with latest telemetry."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    devices = _registry.list_devices(tenant_id=tenant_id, with_telemetry=True)
    return jsonify({"devices": devices, "count": len(devices), "tenant_id": tenant_id})


@axe_fleet_bp.route("/devices", methods=["POST"])
@require_tenant
@_role_required("member")
def add_device(tenant_id: str = ""):
    """Register a new AxeOS device.
    JSON body: { "ip_address": "...", "name": "..." }
    """
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500

    data = request.get_json(silent=True) or {}
    ip = (data.get("ip_address") or "").strip()
    name = (data.get("name") or "").strip()

    if not ip:
        return jsonify({"error": "ip_address is required"}), 400
    emit_event("manual_add.started", tenant_id=tenant_id)

    # Check if already registered (tenant-scoped — the same IP may exist in
    # another tenant's fleet and must not 409 this request). Runs BEFORE the
    # cloud guard so re-adding an existing device surfaces the 409 + device
    # (the operator may have registered it before this deployment change).
    existing = _registry.get_device_by_ip(ip, tenant_id=tenant_id)
    if existing:
        emit_event("manual_add.failed", tenant_id=tenant_id, reason="duplicate")
        return jsonify({"error": "device already registered", "device": existing}), 409

    if _registry.get_removed_by_ip(ip, tenant_id=tenant_id):
        emit_event("manual_add.failed", tenant_id=tenant_id, reason="tombstoned")
        return (
            jsonify(
                {
                    "success": False,
                    "code": "DEVICE_REMOVED",
                    "error": "device was removed; use explicit restore with its valid MAC",
                }
            ),
            409,
        )

    # ── SaaS topology guard: on a cloud deploy a private LAN IP is
    #    unreachable by construction — registering it would create a card
    #    that stays OFFLINE forever (the server poll can't reach it either),
    #    which users read as "a ferramenta não reconhece o device". Reject
    #    with the actionable path instead. Public-IP miners stay allowed
    #    (rare but reachable), and the wizard's diagnose gate still applies
    #    for non-cloud self-hosters.
    from config import is_cloud_deploy
    from axe_fleet.cloud_egress import private_target_on_cloud
    from .scanner import is_private_ip

    cloud_blocked, _cloud_reason = private_target_on_cloud(ip)
    if is_cloud_deploy() and cloud_blocked and not is_private_ip(ip):
        emit_event(
            "manual_add.failed", tenant_id=tenant_id, reason="cloud_private_target"
        )
        return (
            jsonify(
                {
                    "success": False,
                    "is_cloud": True,
                    "code": "CLOUD_PRIVATE_TARGET",
                    "error": "private LAN target unreachable from cloud deploy",
                    "message": (
                        "Este dashboard está na nuvem e não abre socket para a LAN. "
                        "Use um IP literal para enfileirar o AGENTE LOCAL, ou rode o self-host na mesma rede."
                    ),
                }
            ),
            400,
        )

    if is_cloud_deploy() and is_private_ip(ip):
        queued = _registry.enqueue_agent_command(
            "_probe",
            "probe",
            params={"ip": ip, "name": name},
            tenant_id=tenant_id,
        )
        emit_event(
            "manual_add.success" if queued else "manual_add.failed",
            tenant_id=tenant_id,
            reason="queued_for_local_agent" if queued else "agent_queue_unavailable",
        )
        _log_audit(
            tenant_id,
            "fleet.device_probe_queued",
            target=ip,
            details={
                "reason": "cloud_private_ip_agent_probe",
                "queued": bool(queued),
                "tombstone_cleared": False,
            },
        )
        response = {
            "success": bool(queued),
            "queued": bool(queued),
            "is_cloud": True,
            "restored": False,
            "command_id": (queued or {}).get("id"),
            "error": None if queued else "agent command queue unavailable",
            "message": (
                "IP privado enfileirado para o AGENTE LOCAL. Com o agente online na mesma LAN, o miner será sondado e registrado automaticamente — o Render nunca conecta em 192.168.x.x."
                if queued
                else "Não foi possível enfileirar o probe; tente novamente quando a fila do agente estiver disponível."
            ),
        }
        return jsonify(response), (202 if queued else 503)

    # ── Fase 4 · B3: plan enforcement — the FREE tier caps workers per
    #    tenant. Honest rejection: the operator sees the limit and usage
    #    instead of a silent success that exceeds the plan.
    if not _can_add_worker(tenant_id):
        emit_event("manual_add.failed", tenant_id=tenant_id, reason="plan_limit")
        plan = _get_tenant_plan(tenant_id)
        _log_audit(
            tenant_id,
            "fleet.device_add_blocked",
            target=ip,
            details={"reason": "plan_worker_limit", "max_workers": plan["max_workers"]},
        )
        return (
            jsonify(
                {
                    "success": False,
                    "error": "plan worker limit reached",
                    "message": f"O plano {plan['plan']} permite no máximo {plan['max_workers']} workers. Remova um device ou aumente o limite.",
                    "plan": plan["plan"],
                    "max_workers": plan["max_workers"],
                }
            ),
            403,
        )

    # Registration is the contract. Firmware probing is best-effort and
    # must never block the 201 (TEST-NET / blackhole LAN used to stall the
    # request for DETECT_TIMEOUT × probes, past the Playwright actionTimeout).
    try:
        device = _registry.add_device(ip, name or ip, tenant_id=tenant_id)
    except DeviceIdentityConflict as exc:
        emit_event("manual_add.failed", tenant_id=tenant_id, reason="identity_conflict")
        return jsonify({"success": False, "code": exc.code, "error": str(exc)}), 409
    except Exception as e:
        emit_event(
            "manual_add.failed", tenant_id=tenant_id, reason="registration_error"
        )
        log.error("[axe] add_device error: %s", e)
        return jsonify({"error": f"failed to add device: {str(e)}"}), 500

    if not device:
        emit_event("manual_add.failed", tenant_id=tenant_id, reason="tombstoned")
        return (
            jsonify(
                {
                    "success": False,
                    "code": "DEVICE_REMOVED",
                    "error": "device identity was removed; explicit MAC-verified restore required",
                }
            ),
            409,
        )

    firmware = ""
    model = ""
    version = ""
    status = "OFFLINE"
    probe_failure_reason = None
    try:
        from concurrent.futures import ThreadPoolExecutor
        from concurrent.futures import TimeoutError as FuturesTimeout
        from core.registry.detector import detect_firmware, resolve_private_target

        try:
            probe_ip = resolve_private_target(ip)
        except ValueError as exc:
            probe_failure_reason = (
                "dns" if "could not be resolved" in str(exc).lower() else "unreachable"
            )
            log.info("[axe] add_device skip firmware probe for %s", ip)
            probe_ip = None

        fw = None
        if probe_ip:
            pool = ThreadPoolExecutor(max_workers=1)
            try:
                fw = pool.submit(detect_firmware, probe_ip).result(timeout=1.0)
            except FuturesTimeout:
                probe_failure_reason = "timeout"
                log.warning(
                    "[axe] add_device firmware probe timed out for %s", probe_ip
                )
                fw = None
            finally:
                pool.shutdown(wait=False, cancel_futures=True)

        if fw and fw.get("reachable"):
            firmware = fw.get("firmware", "")
            model = fw.get("model", "")
            version = fw.get("version", "")
            status = "ONLINE" if fw.get("adapter_type") else "OFFLINE"
        elif fw:
            reason = fw.get("failure_reason")
            probe_failure_reason = (
                reason
                if reason in {"dns", "timeout", "refused", "auth"}
                else "unreachable"
            )
        else:
            probe_failure_reason = probe_failure_reason or "unreachable"
    except Exception:
        probe_failure_reason = probe_failure_reason or "unreachable"
        log.warning("[axe] add_device firmware probe failed for %s", ip, exc_info=True)

    try:
        # Enrich with auto-detected metadata when available
        if firmware or model:
            try:
                _registry.update_device(
                    device["id"],
                    {
                        "firmware": firmware,
                        "model": model or device.get("model", ""),
                        "firmware_version": version,
                        "status": status,
                    },
                    tenant_id=tenant_id,
                    active_only=True,
                    identity_mac=device.get("mac_address"),
                    expected_ip=ip,
                )
                # Re-fetch so the response carries the enriched fields
                enriched = _registry.get_device(device["id"], tenant_id=tenant_id)
                if enriched:
                    device = enriched
            except DeviceIdentityConflict as exc:
                emit_event(
                    "manual_add.failed",
                    tenant_id=tenant_id,
                    reason="identity_changed_during_probe",
                )
                return (
                    jsonify({"success": False, "code": exc.code, "error": str(exc)}),
                    409,
                )
            except Exception:
                pass  # enrichment is best-effort; base device is still valid

        if probe_failure_reason:
            emit_event(
                "manual_add.failed",
                tenant_id=tenant_id,
                device_id=device.get("id", ""),
                stage="probe",
                reason=probe_failure_reason,
            )
        emit_event(
            "manual_add.success",
            tenant_id=tenant_id,
            device_id=device.get("id", ""),
            status=str(device.get("status") or "OFFLINE").upper(),
        )
        _log_audit(
            tenant_id,
            "fleet.device_added",
            target=device.get("id", ""),
            details={
                "ip": ip,
                "name": name or ip,
                "detected_firmware": firmware or "none",
            },
        )
        return jsonify({"success": True, "device": device}), 201
    except Exception as e:
        log.error("[axe] add_device enrich error: %s", e)
        return jsonify({"success": True, "device": device}), 201


@axe_fleet_bp.route("/devices/removed", methods=["GET"])
@require_tenant
@_role_required("viewer")
def list_removed_devices(tenant_id: str = ""):
    """Tombstoned miners for this tenant. Restore is a separate POST."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    removed = _registry.list_removed(tenant_id=tenant_id)
    return jsonify(
        {
            "devices": removed,
            "count": len(removed),
            "tenant_id": tenant_id,
        }
    )


@axe_fleet_bp.route("/devices/restore", methods=["POST"])
@require_tenant
@_role_required("member")
def restore_removed_device(tenant_id: str = ""):
    """Restore one tombstoned row with an explicit, matching MAC identity.

    Body: {"ip_address": "192.168.1.10", "mac": "02:00:00:00:00:01"}
    Restoration never probes the address and retains the original row/history.
    """
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    data = request.get_json(silent=True) or {}
    ip = (data.get("ip_address") or "").strip()
    mac = normalize_device_mac(data.get("mac"))
    if not ip or not mac:
        return (
            jsonify(
                {"success": False, "error": "ip_address and verified mac are required"}
            ),
            400,
        )
    try:
        tombstone = _registry.get_removed_by_ip(ip, tenant_id=tenant_id)
        if not tombstone:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "no removed device for this IP",
                        "ip_address": ip,
                    }
                ),
                404,
            )
        if normalize_device_mac(tombstone.get("mac_address")) != normalize_device_mac(
            mac
        ):
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "MAC does not match tombstoned device",
                        "code": "DEVICE_IDENTITY_CONFLICT",
                    }
                ),
                409,
            )
        cleared = _registry.clear_tombstone(ip, tenant_id=tenant_id, mac_address=mac)
    except DeviceIdentityConflict as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "device identity conflict",
                    "code": "DEVICE_IDENTITY_CONFLICT",
                    "detail": str(exc),
                }
            ),
            409,
        )
    if not cleared:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "no removed device for this IP",
                    "ip_address": ip,
                }
            ),
            404,
        )
    _log_audit(
        tenant_id,
        "fleet.device_restored",
        target=cleared.get("id") or ip,
        details={"ip": ip, "name": cleared.get("name") or ""},
    )
    return jsonify(
        {
            "success": True,
            "restored": True,
            "ip_address": ip,
            "device_id": cleared.get("id"),
            "message": (
                "Tombstone removido. O AGENTE LOCAL pode registrar este miner "
                "de novo — o dashboard na nuvem não conecta no IP privado."
            ),
        }
    )


@axe_fleet_bp.route("/devices/<device_id>", methods=["DELETE"])
@require_tenant
@_role_required("member")
def remove_device(device_id: str, tenant_id: str = ""):
    """Remove a device from the registry."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    removed = _registry.remove_device(device_id, tenant_id=tenant_id)
    if not removed:
        return jsonify({"error": "device not found"}), 404
    _log_audit(tenant_id, "fleet.device_removed", target=device_id)
    return jsonify({"success": True})


@axe_fleet_bp.route("/devices/<device_id>", methods=["GET"])
@require_tenant
@_role_required("viewer")
def get_device(device_id: str, tenant_id: str = ""):
    """Get device details with recent telemetry."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    device = _registry.get_device(device_id, tenant_id=tenant_id)
    if not device:
        return jsonify({"error": "device not found"}), 404

    telemetry = _registry.get_recent_telemetry(device_id, limit=60, tenant_id=tenant_id)
    latest = _latest_telemetry(telemetry) or None

    return jsonify(
        {
            "device": device,
            "latest_telemetry": latest,
            "telemetry_count": len(telemetry),
        }
    )


# ── Per-device telemetry endpoint ────────────────────────────────────────


@axe_fleet_bp.route("/devices/<device_id>/telemetry", methods=["GET"])
@require_tenant
@_role_required("viewer")
def device_telemetry(device_id: str, tenant_id: str = ""):
    """Get detailed telemetry history for a specific device.
    Query params:
      - limit (int, optional): max entries, default 120
    Returns full telemetry payload with metadata."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    device = _registry.get_device(device_id, tenant_id=tenant_id)
    if not device:
        return jsonify({"error": "device not found"}), 404

    limit = request.args.get("limit", 120, type=int)
    telemetry = _registry.get_recent_telemetry(
        device_id, limit=limit, tenant_id=tenant_id
    )

    return jsonify(
        {
            "device": {
                "id": device["id"],
                "name": device["name"],
                "model": device["model"],
                "ip_address": device["ip_address"],
                "status": device["status"],
            },
            "telemetry": [
                {"ts": e["ts"], "payload": e["payload"]}
                for e in telemetry
                if _is_trusted_payload(e.get("payload"))
            ],
            "count": len(telemetry),
        }
    )


# ── Per-device chart data endpoint ───────────────────────────────────────


_CHART_LIMIT_DEFAULT = 120
_CHART_LIMIT_MAX = 1000


@axe_fleet_bp.route("/devices/<device_id>/chart-data", methods=["GET"])
@require_tenant
@_role_required("viewer")
def device_chart_data(device_id: str, tenant_id: str = ""):
    """Get chart-ready telemetry series for a device.
    Query params:
      - limit (int, optional): max data points, default 120
    Returns structured arrays suitable for direct Chart.js consumption."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    device = _registry.get_device(device_id, tenant_id=tenant_id)
    if not device:
        return jsonify({"error": "device not found"}), 404

    # A non-integer falls back to the default (type=int); the clamp keeps
    # SQLite from ever seeing LIMIT -1 (unbounded) or a huge scan.
    limit = request.args.get("limit", _CHART_LIMIT_DEFAULT, type=int)
    limit = max(1, min(_CHART_LIMIT_MAX, limit))
    series = _registry.get_telemetry_chart_data(
        device_id, limit=limit, tenant_id=tenant_id
    )

    return jsonify(
        {
            "device_id": device_id,
            "device_name": device["name"],
            "series": series,
            "count": len(series["ts"]),
        }
    )


# ── Per-device health score endpoint ─────────────────────────────────────


def _device_issues(device: dict, status: str, tel: dict) -> list:
    """Active issues shared by the per-device health and the fleet summary.
    Temperature uses the same per-family limits as the fleet alerts."""
    from core.alerts.fleet_alerts import THERMAL_LIMITS, _first, fleet_family

    issues = []
    if status == "OFFLINE":
        issues.append("device_offline")
    elif status == "WARNING":
        issues.append("device_warning")
    elif status == "STALE":
        issues.append("telemetry_stale")
    if tel:
        limits = THERMAL_LIMITS[fleet_family(device)]
        # Same aliases as the fleet thermal alert.
        temp = _first(tel, "temperature", "temp_asic", "chip_temp")
        if temp is not None and temp > limits["temperature"][0]:
            issues.append("high_temperature")
        vr = tel.get("temp_vreg", tel.get("vr_temp"))
        if (
            "vr_temperature" in limits
            and isinstance(vr, (int, float))
            and not isinstance(vr, bool)
            and vr > limits["vr_temperature"][0]
        ):
            issues.append("high_vr_temperature")
        hw_pct = tel.get("hw_error_pct")
        if (
            isinstance(hw_pct, (int, float))
            and not isinstance(hw_pct, bool)
            and hw_pct >= 5
        ):
            issues.append("high_hw_error_rate")
        hr = _nonnegative_finite_int(tel.get("hashrate_hs"))
        if hr == 0 and status != "PAUSED":
            issues.append("zero_hashrate")
        else:
            # Same threshold as the fleet hashrate_drop alert.
            from core.alerts.fleet_alerts import LOW_HASHRATE_RATIO

            expected = _nonnegative_finite_int(tel.get("expected_hashrate"))
            if (
                hr
                and expected
                and status != "PAUSED"
                and hr < LOW_HASHRATE_RATIO * expected
            ):
                issues.append("low_hashrate")
    return issues


@axe_fleet_bp.route("/devices/<device_id>/health", methods=["GET"])
@require_tenant
@_role_required("viewer")
def device_health(device_id: str, tenant_id: str = ""):
    """Get health score and status for a specific device.
    Returns health_score (0-100), active issues, and latest telemetry."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    device = _registry.get_device(device_id, tenant_id=tenant_id)
    if not device:
        return jsonify({"error": "device not found"}), 404

    from .models import infer_health_score

    now = int(time.time())
    tel_raw = _registry.get_recent_telemetry(device_id, limit=1, tenant_id=tenant_id)
    # Hardening: only well-formed payloads (must contain hashrate_hs) are
    # trusted. Legacy broken stubs {"device_id": ...} are treated as empty.
    tel = _latest_telemetry(tel_raw)
    health_score = infer_health_score(tel) if tel else 0

    issues = _device_issues(device, device.get("status", "OFFLINE"), tel)

    return jsonify(
        {
            "device_id": device_id,
            "device_name": device["name"],
            "status": device.get("status", "OFFLINE"),
            "health_score": health_score,
            "health_label": _health_label(health_score),
            "active_issues": issues,
            "latest_telemetry": tel,
            "last_seen": device.get("last_seen", 0),
            "age_seconds": now - device.get("last_seen", now),
        }
    )


# ── Per-device history endpoint (Phase C) ─────────────────────────────


@axe_fleet_bp.route("/devices/<device_id>/history", methods=["GET"])
@require_tenant
@_role_required("viewer")
def device_history(device_id: str, tenant_id: str = ""):
    """Get device telemetry history for Chart.js consumption.

    Returns a proximity_history-style list of {ts, hashrate, temperature,
    efficiency_jth, fan_rpm, power_watts} points suitable for a multi-line
    Chart.js graph in the Device Detail panel.

    Query params:
      - limit (int, optional): max data points, default 120
    """
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    device = _registry.get_device(device_id, tenant_id=tenant_id)
    if not device:
        return jsonify({"error": "device not found"}), 404

    limit = request.args.get("limit", 120, type=int)

    # Reuse the existing chart-data series (same axe_telemetry source).
    series = _registry.get_telemetry_chart_data(
        device_id, limit=limit, tenant_id=tenant_id
    )

    # Build a proximity_history-style point list for the Chart.js consumer.
    history = []
    n = len(series["ts"])
    for i in range(n):
        hr = series["hashrate_hs"][i]
        # Efficiency: compute on-the-fly so the caller always gets a value
        # even when the firmware doesn't report it.
        eff = series["efficiency_jth"][i]
        if eff is None and hr and series["power_watts"][i]:
            try:
                eff = round(series["power_watts"][i] / (hr / 1e12), 2)
            except (TypeError, ZeroDivisionError):
                pass
        history.append(
            {
                "ts": series["ts"][i],
                "hashrate": hr,
                "hashrate_str": _fmt_hr(int(hr)) if hr else "—",
                "temperature": series["temperature"][i],
                "efficiency_jth": eff,
                "fan_rpm": series["fan_rpm"][i],
                "power_watts": series["power_watts"][i],
            }
        )

    return jsonify(
        {
            "device_id": device_id,
            "device_name": device["name"],
            "status": device.get("status", "OFFLINE"),
            "history": history,
            "count": len(history),
        }
    )


@axe_fleet_bp.route("/devices/<device_id>/refresh", methods=["POST"])
@require_tenant
@_role_required("member")
def refresh_device(device_id: str, tenant_id: str = ""):
    """Re-detect capabilities and refresh device info."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    device = _registry.get_device(device_id, tenant_id=tenant_id)
    if not device:
        return jsonify({"error": "device not found"}), 404

    from axe_fleet.cloud_egress import private_target_on_cloud

    if private_target_on_cloud(device.get("ip_address") or "")[0]:
        return (
            jsonify(
                {
                    "success": False,
                    "is_cloud": True,
                    "code": "CLOUD_PRIVATE_TARGET",
                    "error": "private LAN target unreachable from cloud deploy",
                }
            ),
            400,
        )

    try:
        conn = AxeOSConnector(device["ip_address"])
        info = conn.fetch_info()
        caps = conn.detect_capabilities()
        _registry.update_device(
            device_id,
            {
                "model": str(info.get("model", "")),
                "firmware": str(info.get("firmware", "")),
                "firmware_version": str(info.get("version", "")),
                "hostname": str(info.get("hostname", "")),
                "status": "ONLINE" if info.get("hashrate") else "IDLE",
                "capabilities": caps,
            },
        )
        return jsonify({"success": True, "capabilities": caps})
    except AxeOSConnectorError as e:
        return jsonify({"error": f"device unreachable: {str(e)}"}), 503


# ── Tenant-aware auth decorators (defined above, before first route) ──


def _require_local_or_session(f):
    """Require either localhost access or an active Flask session.

    This is a lightweight security layer for device control endpoints.
    In production, replace with full JWT/OAuth authentication.
    """

    @wraps(f)
    def wrapper(*args, **kwargs):
        from config import is_cloud_deploy
        from services.tenant import is_local_operator

        remote = request.remote_addr or ""
        proxied = bool(
            request.headers.get("X-Forwarded-For") or request.headers.get("Forwarded")
        )
        # Behind Render's proxy every visitor is loopback: proxied or cloud
        # traffic is never "local", whatever remote_addr says.
        is_local = is_local_operator() or (
            remote == request.host.split(":")[0]
            and not proxied
            and not is_cloud_deploy()
        )

        # Open self-host mode is deliberately local-only. A raw arbitrary
        # header is not authentication and must never unlock physical miner
        # control over a tailnet or public bind.
        if is_local and not auth_configured():
            return f(*args, **kwargs)

        # Check for active Flask session
        if session and session.get("authenticated"):
            return f(*args, **kwargs)

        # Validate credentials — NEVER trust a raw opaque header. A Bearer
        # token must decode/verify as a real JWT; an X-API-Key must resolve
        # to a configured tenant key (multi-tenant isolation preserved).
        from services.auth import verify_token, resolve_tenant_for_api_key

        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer ") and verify_token(
            auth[7:], expected_type="access"
        ):
            return f(*args, **kwargs)
        api_key = request.headers.get("X-API-Key", "")
        if api_key and resolve_tenant_for_api_key(api_key) is not None:
            return f(*args, **kwargs)
        log.warning("[axe] Unauthorized device control attempt from %s", remote)
        return (
            jsonify(
                {
                    "error": "authentication required — device control restricted to localhost or authenticated session"
                }
            ),
            401,
        )

    return wrapper


def _operational_confirmation_response(
    target_id: str,
    command: str,
    tenant_id: str,
    parameters: dict,
    *,
    consume: bool = True,
):
    """Issue a one-time confirmation, or consume it when ``consume`` is set.

    Device dispatch passes ``consume=False`` so ``authorize_adapter_dispatch``
    is the only function that burns the token, for both the HTTP route and
    the background auto-pilot.
    """
    if not requires_confirmation(command):
        return None
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"success": False, "error": "JSON object required"}), 400
    token = data.get("confirmation_token")
    if not token:
        confirmation = issue_confirmation(tenant_id, target_id, command, parameters)
        _log_audit(
            tenant_id,
            "fleet.command_confirmation_issued",
            target=target_id,
            details={"command": command, "parameter_keys": sorted(parameters)},
        )
        return (
            jsonify(
                {
                    "success": False,
                    "confirmation_required": True,
                    "target_id": target_id,
                    "command": command,
                    "confirmation_token": confirmation["confirmation_token"],
                    "expires_at": confirmation["expires_at"],
                }
            ),
            202,
        )
    if not consume:
        return None
    if not consume_confirmation(token, tenant_id, target_id, command, parameters):
        _log_audit(
            tenant_id,
            "fleet.command_confirmation_rejected",
            target=target_id,
            details={"command": command, "reason": "invalid_or_expired"},
        )
        return (
            jsonify(
                {
                    "success": False,
                    "error": "invalid, expired, or already used confirmation",
                }
            ),
            409,
        )
    return None


def _command_confirmation_response(device_id: str, command: str, tenant_id: str):
    """Confirm a supported physical miner command before dispatching it."""
    # Do not mint an authorization artifact for an unknown device or a
    # capability that cannot execute. _execute_device_command repeats these
    # checks immediately before dispatch to avoid TOCTOU surprises.
    device = _registry.get_device(device_id, tenant_id=tenant_id) if _registry else None
    if not device:
        return jsonify({"error": "device not found"}), 404
    capabilities = device.get("capabilities", {})
    if not capabilities.get(command):
        return jsonify({"error": f"'{command}' not supported by this device"}), 400
    return _operational_confirmation_response(
        device_id, command, tenant_id, {}, consume=False
    )


def _command_dry_run_response(device_id: str, command: str, tenant_id: str):
    """Keep physical commands read-only unless execution is explicit."""
    device = _registry.get_device(device_id, tenant_id=tenant_id) if _registry else None
    if not device:
        return jsonify({"success": False, "error": "device not found"}), 404
    if not (device.get("capabilities") or {}).get(command):
        return (
            jsonify(
                {"success": False, "error": f"'{command}' not supported by this device"}
            ),
            400,
        )
    data, error = _request_json_object()
    if error:
        return error
    dry_run = data.get("dry_run", True)
    if not isinstance(dry_run, bool):
        return jsonify({"success": False, "error": "dry_run must be a boolean"}), 400
    if not dry_run:
        return None
    _log_audit(
        tenant_id,
        "fleet.device_command_dry_run",
        target=device_id,
        details={"command": command},
    )
    return jsonify(
        {
            "success": True,
            "dry_run": True,
            "read_only": True,
            "device_id": device_id,
            "command": command,
            "would_require_confirmation": requires_confirmation(command),
        }
    )


_CONFIG_INT_LIMITS = {
    "frequency": (100, 1200),
    "coreVoltage": (500, 2000),
    "fanSpeed": (0, 100),
}
_CONFIG_TEXT_LIMITS = {"pool": 255, "poolUser": 255, "hostname": 63}
_TUYA_REGIONS = frozenset({"us", "eu", "cn", "in"})


def _validate_device_settings(settings: object) -> tuple[dict | None, str | None]:
    """Validate the documented AxeOS settings before a physical write.

    The public endpoint previously forwarded arbitrary JSON directly to the
    firmware. Keep the documented keys compatible, but fail closed for unknown
    fields and unsafe ranges so a malformed client cannot overclock a miner or
    alter its pool configuration accidentally.
    """
    if not isinstance(settings, dict) or not settings:
        return None, "settings object required"
    normalized = {}
    for key, value in settings.items():
        if key in _CONFIG_INT_LIMITS:
            if isinstance(value, bool) or not isinstance(value, int):
                return None, f"{key} must be an integer"
            lower, upper = _CONFIG_INT_LIMITS[key]
            if not lower <= value <= upper:
                return None, f"{key} must be between {lower} and {upper}"
            normalized[key] = value
        elif key in _CONFIG_TEXT_LIMITS:
            if not isinstance(value, str):
                return None, f"{key} must be a string"
            text = value.strip()
            if not text or len(text) > _CONFIG_TEXT_LIMITS[key]:
                return None, f"{key} has an invalid length"
            if any(ord(char) < 32 for char in text):
                return None, f"{key} contains invalid characters"
            normalized[key] = text
        else:
            return None, f"unsupported setting: {key}"
    return normalized, None


def _request_json_object() -> tuple[dict | None, tuple | None]:
    """Return a JSON object or a consistent 400 response."""
    data = request.get_json(silent=True)
    if data is None:
        return {}, None
    if not isinstance(data, dict):
        return None, (jsonify({"success": False, "error": "JSON object required"}), 400)
    return data, None


def _valid_target_id(value: object, field: str) -> tuple[str | None, str | None]:
    """Reject empty/control-character identifiers before external dispatch."""
    if not isinstance(value, str):
        return None, f"{field} is required"
    normalized = value.strip()
    if (
        not normalized
        or len(normalized) > 128
        or any(ord(char) < 32 for char in normalized)
    ):
        return None, f"{field} is invalid"
    return normalized, None


def _validated_tuya_values(
    data: dict, *, require_credentials: bool
) -> tuple[dict | None, str | None]:
    """Normalize a Tuya credential payload without logging its secrets."""
    values = {}
    limits = {"access_id": 256, "access_secret": 512, "uid": 256}
    for field, limit in limits.items():
        raw = data.get(field)
        if raw is None:
            if require_credentials and field in {"access_id", "access_secret"}:
                return None, "access_id and access_secret are required"
            continue
        if not isinstance(raw, str):
            return None, f"{field} must be a string"
        value = raw.strip()
        if not value:
            if require_credentials and field in {"access_id", "access_secret"}:
                return None, "access_id and access_secret are required"
            continue
        if len(value) > limit or any(ord(char) < 32 for char in value):
            return None, f"{field} is invalid"
        values[field] = value

    raw_region = data.get("region", "us" if require_credentials else None)
    if raw_region is not None:
        if not isinstance(raw_region, str):
            return None, "region must be a string"
        region = raw_region.strip().lower()
        if region not in _TUYA_REGIONS:
            return None, "region must be one of: us, eu, cn, in"
        values["region"] = region
    return values, None


def _safe_control_error(value: object, *sensitive_values: object) -> str:
    """Remove known credential values before an error reaches logs or APIs."""
    message = str(value or "operation failed")
    for sensitive in sensitive_values:
        secret = str(sensitive or "")
        if secret:
            message = message.replace(secret, "[REDACTED]")
    return message[:300]


# ── Device commands ─────────────────────────────────────────────────────


@axe_fleet_bp.route("/devices/<device_id>/restart", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def restart_device(device_id: str, tenant_id: str = ""):
    """Restart a device. Requires restart capability."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    dry_run = _command_dry_run_response(device_id, "restart", tenant_id)
    if dry_run is not None:
        return dry_run
    confirmation = _command_confirmation_response(device_id, "restart", tenant_id)
    if confirmation is not None:
        return confirmation
    return _execute_device_command(device_id, "restart", tenant_id=tenant_id)


@axe_fleet_bp.route("/devices/<device_id>/identify", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def identify_device(device_id: str, tenant_id: str = ""):
    """Flash device LED/screen for identification."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    dry_run = _command_dry_run_response(device_id, "identify", tenant_id)
    if dry_run is not None:
        return dry_run
    confirmation = _command_confirmation_response(device_id, "identify", tenant_id)
    if confirmation is not None:
        return confirmation
    return _execute_device_command(device_id, "identify", tenant_id=tenant_id)


@axe_fleet_bp.route("/devices/<device_id>/pause", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def pause_device(device_id: str, tenant_id: str = ""):
    """Pause hashing on a device (ESP-Miner miningPause).

    Agent-managed devices route through the LOCAL agent command queue (the
    cloud can't reach the home LAN); direct devices hit the AxeOS HTTP API.
    """
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    dry_run = _command_dry_run_response(device_id, "pause", tenant_id)
    if dry_run is not None:
        return dry_run
    confirmation = _command_confirmation_response(device_id, "pause", tenant_id)
    if confirmation is not None:
        return confirmation
    return _execute_device_command(device_id, "pause", tenant_id=tenant_id)


@axe_fleet_bp.route("/devices/<device_id>/resume", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def resume_device(device_id: str, tenant_id: str = ""):
    """Resume hashing on a paused device (ESP-Miner miningResume)."""
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    dry_run = _command_dry_run_response(device_id, "resume", tenant_id)
    if dry_run is not None:
        return dry_run
    confirmation = _command_confirmation_response(device_id, "resume", tenant_id)
    if confirmation is not None:
        return confirmation
    return _execute_device_command(device_id, "resume", tenant_id=tenant_id)


@axe_fleet_bp.route("/devices/<device_id>/config", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def configure_device(device_id: str, tenant_id: str = ""):
    """Update device settings.
    JSON body: { "settings": { "frequency": 600, "coreVoltage": 1200 } }
    """
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    device = _registry.get_device(device_id, tenant_id=tenant_id)
    if not device:
        return jsonify({"error": "device not found"}), 404

    data, error = _request_json_object()
    if error:
        return error
    settings, error_message = _validate_device_settings(data.get("settings"))
    if error_message:
        _log_audit(
            tenant_id,
            "fleet.device_config_rejected",
            target=device_id,
            details={"reason": error_message},
        )
        return jsonify({"error": error_message}), 400
    dry_run = data.get("dry_run", True)
    if not isinstance(dry_run, bool):
        return jsonify({"error": "dry_run must be a boolean"}), 400

    caps = device.get("capabilities", {})
    if not caps.get("configure"):
        return jsonify({"error": "configuration not supported by this device"}), 400

    # Validate settings against capabilities
    if "frequency" in settings and not caps.get("frequencyControl"):
        return jsonify({"error": "frequency control not supported by this device"}), 400
    if "coreVoltage" in settings and not caps.get("voltageControl"):
        return jsonify({"error": "voltage control not supported by this device"}), 400

    if dry_run:
        _log_audit(
            tenant_id,
            "fleet.device_config_dry_run",
            target=device_id,
            details={"settings_keys": sorted(settings)},
        )
        return jsonify({"success": True, "dry_run": True, "settings": settings})

    from services.safety_policy import can_execute_physical_command

    if not can_execute_physical_command():
        _log_audit(
            tenant_id,
            "fleet.device_config_blocked",
            target=device_id,
            details={"reason": "deployment_policy_disabled"},
        )
        return (
            jsonify(
                {
                    "success": False,
                    "error": "physical commands are disabled by deployment policy",
                    "code": "PHYSICAL_COMMANDS_DISABLED",
                    "read_only": True,
                }
            ),
            503,
        )

    confirmation = _operational_confirmation_response(
        device_id, "configure", tenant_id, {"settings": settings}
    )
    if confirmation is not None:
        return confirmation

    core_device = _fleet_device_for_safety(device, tenant_id)
    safety_command = "set_frequency" if "frequency" in settings else "configure"
    safety_result = _safety_engine.validate_command(
        core_device, safety_command, settings
    )
    if not safety_result.allowed:
        return _safety_block_response(
            device_id,
            "configure",
            tenant_id,
            safety_result.reason or "SafetyEngine blocked action",
        )

    try:
        conn = AxeOSConnector(device["ip_address"])
        result = conn.update_settings(settings)
        command_success = isinstance(result, dict) and bool(result.get("success"))
        _log_audit(
            tenant_id,
            (
                "fleet.device_config_applied"
                if command_success
                else "fleet.device_config_failed"
            ),
            target=device_id,
            details={
                "settings_keys": sorted(settings),
                "success": command_success,
            },
        )
        return (
            jsonify({"success": command_success, "result": result}),
            200 if command_success else 502,
        )
    except AxeOSConnectorError as e:
        _log_audit(
            tenant_id,
            "fleet.device_config_failed",
            target=device_id,
            details={"error": str(e), "settings_keys": sorted(settings)},
        )
        return jsonify({"error": str(e)}), 503


# ── Fleet summary ──────────────────────────────────────────────────────


@axe_fleet_bp.route("/summary", methods=["GET"])
@require_tenant
@_role_required("viewer")
def fleet_summary(tenant_id: str = ""):
    """Fleet-wide summary: total, online, offline, total hashrate, etc.

    Payload mirrors fleet_health: every device entry carries the same
    per-device advice/latency layer (latency_ms + advice) so consumers can
    swap endpoints without schema drift.
    """
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    # Reconcile the stored status with the newest trusted telemetry. Reading
    # only the device row can leave ONLINE frozen after the agent stops.
    devices = _registry.list_devices(tenant_id=tenant_id, with_telemetry=True)
    quarantines = _safe_telemetry_quarantines(tenant_id)
    total = len(devices)
    # Reachability via the shared helper (ONLINE/WARNING/HASHING). WARNING is
    # kept in its own bucket (mirrors fleet_health) — a degraded-but-reachable
    # miner must never be counted as offline.
    online = 0
    warning = 0
    for d in devices:
        status = d.get("status", "OFFLINE")
        if status == "WARNING":
            warning += 1
        elif device_status_is_online(status):
            online += 1
    offline = total - online - warning
    from .models import infer_health_score

    from .models import derived_efficiency_jth

    now = int(time.time())
    total_hr = 0
    total_power = 0.0
    power_devices = 0
    eff_power = 0.0
    eff_th = 0.0
    enriched_devices = []
    for d in devices:
        # list_devices(with_telemetry=True) already selected the latest
        # trusted sample for this tenant in one batch. Do not issue a second
        # per-device query (or synthesize data when the batch has no sample).
        p = d.get("telemetry")
        p = p if _is_trusted_payload(p) else {}
        measured_hr = p.get("hashrate_hs")
        status = d.get("status", "OFFLINE")
        reported_hr = _nonnegative_finite_int(measured_hr)
        reachable = status == "WARNING" or device_status_is_online(status)
        current_hr = reported_hr if reachable else 0
        total_hr += current_hr
        watts = p.get("power_watts")
        has_watts = (
            isinstance(watts, (int, float))
            and not isinstance(watts, bool)
            and watts == watts
            and 0 < watts < float("inf")
        )
        if reachable and has_watts:
            total_power += float(watts)
            power_devices += 1
            if current_hr > 0:
                eff_power += float(watts)
                eff_th += current_hr / 1e12
        efficiency, efficiency_calc = derived_efficiency_jth(p)
        # Reachability latency (PING) — only probed for reachable statuses so
        # the endpoint never blocks on dead IPs (mirrors fleet_health).
        latency_ms = None
        # agent_managed devices live on the user's LAN — the cloud can NEVER
        # reach them, so a latency probe would block every /summary call with
        # a useless 0.75s TCP timeout per device. Skip it (PING renders '—').
        if device_status_is_online(status) and not int(d.get("agent_managed", 0) or 0):
            latency_ms = _probe_miner_latency_ms(d.get("ip_address", ""))
        advice = _device_advice(status, p, latency_ms)
        telemetry_quarantine = quarantines.get(d["id"], {})
        if telemetry_quarantine:
            advice.append(
                "telemetry quarantined: "
                + ", ".join(telemetry_quarantine.get("fields") or [])
            )
        # Enrich device with latest telemetry metrics
        enriched = dict(d)
        # Capabilities as a supported-command ARRAY (shared helper with
        # fleet_health): the FLEET COMMAND CENTER renders the restart/
        # identify buttons off this list — a dict here would fail
        # Array.isArray() in the JS and drop every agent-managed device
        # into READ-ONLY.
        enriched["capabilities"] = _caps_supported_commands(d.get("capabilities"))
        enriched["latency_ms"] = latency_ms
        enriched["advice"] = advice
        enriched["telemetry_quarantine"] = telemetry_quarantine or None
        telemetry_ts = _valid_telemetry_ts(p.get("ts"))
        uptime_seconds = p.get("uptime_seconds")
        enriched["_telemetry"] = {
            "hashrate_hs": current_hr if measured_hr is not None else None,
            "hashrate_str": (_fmt_hr(current_hr) if measured_hr is not None else "—"),
            "last_known_hashrate_hs": (
                reported_hr if not reachable and reported_hr > 0 else None
            ),
            "temperature": p.get("temperature"),
            "fan_speed": p.get("fan_speed"),
            "fan_rpm": p.get("fan_rpm"),
            "power_watts": p.get("power_watts"),
            "efficiency_jth": efficiency,
            "efficiency_calc": efficiency_calc,
            "shares_accepted": p.get("shares_accepted"),
            "shares_rejected": p.get("shares_rejected"),
            "shares_stale": p.get("shares_stale"),
            "uptime_seconds": uptime_seconds,
            "uptime_str": _fmt_uptime(uptime_seconds),
            "best_diff": p.get("best_diff"),
            "hw_error_pct": p.get("hw_error_pct"),
            "voltage_mv": p.get("voltage_mv"),
            "frequency_mhz": p.get("frequency_mhz"),
            "wifi_rssi": p.get("wifi_rssi"),
            "free_heap": p.get("free_heap"),
            # Fase 5 parity with fleet_health: chip/ASIC/VR temps, hashrate
            # windows and pool passthrough — consumers can swap endpoints.
            "chip_temp": p.get("chip_temp"),
            "vr_temp": p.get("vr_temp"),
            "temp_asic": p.get("temp_asic"),
            "temp_vreg": p.get("temp_vreg"),
            "hashrate_1m": p.get("hashrate_1m"),
            "hashrate_10m": p.get("hashrate_10m"),
            "hashrate_1h": p.get("hashrate_1h"),
            "stratum_status": p.get("stratum_status", ""),
            "pool_url": p.get("pool_url", ""),
            "pool_user": p.get("pool_user", ""),
            # Worker-intelligence: current stratum diff target + last-share
            # timestamp (best-effort — None when the firmware doesn't expose
            # them; the LIVE MINING panel renders an honest '—').
            "pool_diff": p.get("pool_diff"),
            "last_share_ts": p.get("last_share_ts"),
            "ts": telemetry_ts,
            "age_seconds": (
                max(0, now - telemetry_ts) if telemetry_ts is not None else None
            ),
        }
        # Same score and issues as /devices/<id>/health (infer_health_score
        # returns an int; reading it as a dict used to force "unknown/50").
        score = infer_health_score(p) if p else 0
        enriched["_health"] = {
            "score": score,
            "label": _health_label(score) if p else "unknown",
            "issues": _device_issues(d, status, p),
        }
        enriched_devices.append(enriched)

    return jsonify(
        {
            "total_devices": total,
            "online": online,
            "warning": warning,
            "offline": offline,
            "total_hashrate_hs": total_hr,
            "total_hashrate_str": _fmt_hr(total_hr),
            # Only reachable devices that measure power count; None (never 0)
            # when no device reports it. Efficiency is CALC over devices that
            # report both power and hashrate.
            "total_power_watts": round(total_power, 1) if power_devices else None,
            "power_reporting_devices": power_devices,
            "fleet_efficiency_jth": (
                round(eff_power / eff_th, 2) if eff_th > 0 else None
            ),
            "fleet_efficiency_calc": True,
            "devices": enriched_devices,
        }
    )


# ── Test / seed endpoint ──────────────────────────────────────────────


@axe_fleet_bp.route("/test-devices", methods=["POST"])
@require_tenant
@_role_required("member")
def seed_test_devices(tenant_id: str = ""):
    """Populate fleet with simulated AxeOS devices for testing.
    Creates 4 devices with realistic telemetry (hashrate, temp, fan, power,
    uptime, best diff) and capabilities (restart, identify, pause).

    GATED by DEBUG_MOCK and cloud detection: cloud deployments always deny
    synthetic seeding, even with DEBUG_MOCK=1. Local dev additionally needs
    tenant/member authorization.

    Tenant-scoped: seeded devices are persisted under the caller's tenant
    so they never pollute another tenant's fleet.

    Use DELETE /api/axe-fleet/devices/<id> to remove individual devices
    after testing.
    """
    from config import is_cloud_deploy

    if is_cloud_deploy() or os.environ.get("DEBUG_MOCK") != "1":
        return (
            jsonify(
                {"error": "test-devices endpoint disabled (local DEBUG_MOCK=1 only)"}
            ),
            403,
        )
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500

    now = int(time.time())
    devices = _registry.list_devices(tenant_id=tenant_id)
    if len(devices) >= 4:
        return (
            jsonify(
                {
                    "error": "Fleet already has devices — remove them first or use individual IP add",
                    "device_count": len(devices),
                }
            ),
            409,
        )

    mock_devices = [
        {
            "name": "Garage Bitaxe",
            "ip": "192.168.1.100",
            "model": "Bitaxe ULP",
            "firmware": "AxeOS",
            "version": "2.6.0",
            "hostname": "bitaxe-garage",
            "status": "ONLINE",
            "hashrate_hs": 5200000000000,  # 5.2 TH/s
            "temperature": 62,
            "fan_speed": 80,
            "fan_rpm": 4200,
            "power_watts": 42,
            "voltage_mv": 1200,
            "frequency_mhz": 525,
            "best_diff": "42.8T",
            "uptime_seconds": 259200,  # 3 days
            "efficiency_jth": round(42 / 5.2, 2),
            "shares_accepted": 15823,
            "shares_rejected": 47,
            "hw_error_pct": 0.3,
            "wifi_rssi": -65,
            "free_heap": 128000,
        },
        {
            "name": "Office NerdAxe",
            "ip": "192.168.1.101",
            "model": "NerdAxe v2",
            "firmware": "AxeOS",
            "version": "2.5.1",
            "hostname": "nerdaxe-office",
            "status": "ONLINE",
            "hashrate_hs": 2100000000000,  # 2.1 TH/s
            "temperature": 58,
            "fan_speed": 65,
            "fan_rpm": 3800,
            "power_watts": 18,
            "voltage_mv": 1100,
            "frequency_mhz": 450,
            "best_diff": "12.5T",
            "uptime_seconds": 604800,  # 7 days
            "efficiency_jth": round(18 / 2.1, 2),
            "shares_accepted": 45231,
            "shares_rejected": 89,
            "hw_error_pct": 0.2,
            "wifi_rssi": -72,
            "free_heap": 95000,
        },
        {
            "name": "Lab Bitaxe (hot)",
            "ip": "192.168.1.102",
            "model": "Bitaxe Max",
            "firmware": "AxeOS",
            "version": "2.6.0",
            "hostname": "bitaxe-lab",
            "status": "WARNING",
            "hashrate_hs": 3800000000000,  # 3.8 TH/s
            "temperature": 82,  # High temp → warning
            "fan_speed": 100,
            "fan_rpm": 5200,
            "power_watts": 38,
            "voltage_mv": 1250,
            "frequency_mhz": 500,
            "best_diff": "28.3T",
            "uptime_seconds": 43200,  # 12 hours
            "efficiency_jth": round(38 / 3.8, 2),
            "shares_accepted": 5872,
            "shares_rejected": 215,
            "hw_error_pct": 3.5,  # High error rate
            "wifi_rssi": -85,
            "free_heap": 72000,
        },
        {
            "name": "Basement S19",
            "ip": "192.168.1.200",
            "model": "Antminer S19 Pro",
            "firmware": "Braiins OS+",
            "version": "22.0",
            "hostname": "s19-basement",
            "status": "OFFLINE",
            "hashrate_hs": 0,
            "temperature": None,
            "fan_speed": 0,
            "fan_rpm": 0,
            "power_watts": 0,
            "voltage_mv": None,
            "frequency_mhz": 0,
            "best_diff": "",
            "uptime_seconds": 0,
            "efficiency_jth": None,
            "shares_accepted": 0,
            "shares_rejected": 0,
            "hw_error_pct": 0.0,
            "wifi_rssi": None,
            "free_heap": 0,
        },
    ]

    created = []
    for m in mock_devices:
        device_id = uuid.uuid4().hex[:12]

        # Register device
        device_dict = {
            "id": device_id,
            "name": m["name"],
            "model": m["model"],
            "manufacturer": (
                "Bitaxe"
                if "Bitaxe" in m["model"] or "NerdAxe" in m["model"]
                else "Bitmain"
            ),
            "firmware": m["firmware"],
            "firmware_version": m["version"],
            "api_version": "2.0.0",
            "ip_address": m["ip"],
            "hostname": m["hostname"],
            "mac_address": "",
            "last_seen": now if m["hashrate_hs"] > 0 else 0,
            "status": m["status"],
            "group_id": "test-fleet",
            "added_at": now,
            "updated_at": now,
            "tenant_id": tenant_id,
        }

        # Set capabilities based on firmware
        caps = {
            "telemetry": True,
            "statistics": True,
            "restart": m["status"] == "ONLINE" or m["status"] == "WARNING",
            "identify": m["status"] == "ONLINE" or m["status"] == "WARNING",
            "pause": m["firmware"] == "AxeOS",
            "resume": m["firmware"] == "AxeOS",
            "frequencyControl": m["firmware"] == "AxeOS",
            "voltageControl": m["firmware"] == "AxeOS",
            "powerControl": False,
            "configure": m["firmware"] == "AxeOS",
        }
        device_dict["capabilities"] = caps

        # Persist via registry internals
        _registry._persist_device(device_dict)

        # Populate telemetry (10 historical data points for charts)
        for i in range(10):
            ts = now - (9 - i) * 300  # 5 min intervals
            temp_variation = (i % 3 - 1) * 2  # -2, 0, +2
            hr_variation = m["hashrate_hs"] * (1 + (i % 5 - 2) * 0.02)  # ±4%

            tel = {
                "ts": ts,
                "device_id": device_id,
                "hashrate_hs": int(hr_variation) if m["hashrate_hs"] > 0 else 0,
                "temperature": (
                    m["temperature"] + temp_variation
                    if m["temperature"] is not None
                    else None
                ),
                # Fase 5: chip/ASIC/VR temps + hashrate windows (matches the
                # app.py auto-seed) so SEED TEST cards show real values.
                "chip_temp": (
                    m["temperature"] + temp_variation + 8
                    if m["temperature"] is not None
                    else None
                ),
                "vr_temp": (
                    m["temperature"] + temp_variation + 5
                    if m["temperature"] is not None
                    else None
                ),
                "temp_asic": (
                    m["temperature"] + temp_variation + 8
                    if m["temperature"] is not None
                    else None
                ),
                "temp_vreg": (
                    m["temperature"] + temp_variation + 5
                    if m["temperature"] is not None
                    else None
                ),
                "hashrate_1m": int(hr_variation) if m["hashrate_hs"] > 0 else None,
                "hashrate_10m": int(hr_variation) if m["hashrate_hs"] > 0 else None,
                "hashrate_1h": int(m["hashrate_hs"]) if m["hashrate_hs"] > 0 else None,
                "fan_speed": m["fan_speed"],
                "fan_rpm": m["fan_rpm"],
                "power_watts": m["power_watts"],
                "voltage_mv": m["voltage_mv"],
                "frequency_mhz": m["frequency_mhz"],
                "best_diff": m["best_diff"],
                "uptime_seconds": m["uptime_seconds"] + ts - now,
                "efficiency_jth": m["efficiency_jth"],
                "shares_accepted": max(0, m["shares_accepted"] + (i - 5) * 100),
                "shares_rejected": max(0, m["shares_rejected"] + (i - 5) * 5),
                "hw_error_pct": m["hw_error_pct"],
                "wifi_rssi": m["wifi_rssi"],
                "free_heap": m["free_heap"],
                "stratum_status": (
                    "connected" if m["hashrate_hs"] > 0 else "disconnected"
                ),
            }
            _registry.save_telemetry(device_id, tel)

        created.append(device_dict)

    log.info("[axe] seeded %d test devices", len(created))
    return jsonify({"success": True, "devices": created, "count": len(created)}), 201


# ── LAN miner discovery (subnet scan) ────────────────────────────────────
# Background scan store: scan_id → {status, cidr, total, scanned, found, error,
# created_at, tenant_id}. Scans run in a daemon thread; the UI polls
# GET /scan/<id> for progress. Tenant-scoped: a scan started by one tenant is
# never readable by another (mirrors _power_cycle_tasks isolation).
_scans: dict = {}
_scans_lock = threading.Lock()
_SCANS_MAX = 20


def _gc_scans() -> None:
    """Evict scans when the store exceeds _SCANS_MAX (FIFO by age).

    Finished scans are evicted first; if the store is STILL over the cap
    (e.g. many concurrent scans still running), the oldest entries are
    dropped regardless of status so a flood of scan requests can never grow
    the store unboundedly.
    """
    if len(_scans) <= _SCANS_MAX:
        return
    # 1) Drop finished scans (oldest first).
    finished = [
        sid for sid, s in _scans.items() if s.get("status") in ("done", "error")
    ]
    finished.sort(key=lambda sid: _scans[sid].get("created_at", 0))
    for sid in finished[: len(_scans) - _SCANS_MAX]:
        _scans.pop(sid, None)
    # 2) Fallback: still over the cap → drop oldest regardless of status.
    if len(_scans) > _SCANS_MAX:
        overflow = len(_scans) - _SCANS_MAX
        oldest = sorted(_scans, key=lambda sid: _scans[sid].get("created_at", 0))[
            :overflow
        ]
        for sid in oldest:
            _scans.pop(sid, None)


@axe_fleet_bp.route("/scan/subnets", methods=["GET"])
@require_tenant
@_role_required("viewer")
def scan_suggest_subnets(tenant_id: str = ""):
    """Suggest local subnets to scan, derived from this host's interfaces.

    Also reports `is_cloud` so the UI can switch to the local-agent
    onboarding: on a cloud deploy, suggest_subnets() returns [] (the host's
    interfaces are the PaaS VPC, not the user's LAN) and scan/IP-add are
    impossible."""
    from config import is_cloud_deploy
    from .scanner import suggest_subnets

    try:
        subnets = suggest_subnets()
    except Exception as e:  # noqa: BLE001
        log.warning("[axe] suggest_subnets error: %s", e)
        subnets = []
    return jsonify({"subnets": subnets, "is_cloud": is_cloud_deploy()})


@axe_fleet_bp.route("/scan", methods=["POST"])
@require_tenant
@_role_required("member")
def start_scan(tenant_id: str = ""):
    """Start an asynchronous LAN scan for miners.
    JSON body: { "cidr": "192.168.1.0/24" }
    Returns { scan_id } immediately; poll GET /api/axe-fleet/scan/<id> for
    progress. The scan thread is daemonized and capped by scanner.MAX_HOSTS.
    """
    from .scanner import scan_subnet

    # ── SaaS topology guard: a cloud host (Render etc.) can NEVER reach the
    #    user's home LAN, so a subnet scan from here is guaranteed to find
    #    nothing — it would only burn the server on a 250-host probe fan-out.
    #    Block it and point the operator at the local agent instead.
    from config import is_cloud_deploy

    if is_cloud_deploy():
        return (
            jsonify(
                {
                    "success": False,
                    "is_cloud": True,
                    "error": "subnet scan unavailable on cloud deploy",
                    "message": "Este dashboard roda na nuvem e não alcança a sua LAN. Instale o AGENTE LOCAL (Fleet → CONNECT AGENT) — ele roda na sua rede, descobre os miners e conecta para fora.",
                }
            ),
            400,
        )

    data = request.get_json(silent=True) or {}
    cidr = (data.get("cidr") or "").strip()
    if not cidr:
        from .scanner import suggest_subnets

        try:
            suggested = suggest_subnets()
        except Exception:  # noqa: BLE001
            suggested = []
        cidr = suggested[0] if suggested else ""
    if not cidr:
        return jsonify({"error": "cidr is required — e.g. 192.168.1.0/24"}), 400

    # ── Anti-flood guard: one active scan per tenant. A LAN scan fans out up
    #    to 64 concurrent probes; without this cap, a member could spam POST
    #    /scan and saturate the network with parallel probe threads. The
    #    store cap alone only bounds memory, not thread/socket churn.
    #    Check + insert happen under ONE lock acquisition so two racing
    #    requests for the same tenant can never both pass the guard.
    scan_id = uuid.uuid4().hex[:12]
    now = int(time.time())
    with _scans_lock:
        for _sid, _s in _scans.items():
            if _s.get("tenant_id") == tenant_id and _s.get("status") == "running":
                return (
                    jsonify(
                        {
                            "error": "scan already running for this tenant",
                            "scan_id": _sid,
                        }
                    ),
                    409,
                )
        _scans[scan_id] = {
            "id": scan_id,
            "tenant_id": tenant_id,
            "cidr": cidr,
            "status": "running",
            "total": 0,
            "scanned": 0,
            "found": [],
            # Alive-vs-miner layer + private-LAN topology hint (scanner).
            "alive": 0,
            "alive_ips": [],
            "hint": None,
            "error": None,
            "created_at": now,
        }
        _gc_scans()
    # Local reference for the daemon thread's closures (the store dict itself
    # is the source of truth; mutations below are visible to readers).
    scan = _scans[scan_id]
    scan_request_id = get_request_id() or new_request_id("scan")
    emit_event(
        "fleet.discovery.started",
        correlation_id=scan_request_id,
        tenant_id=tenant_id,
        scan_id=scan_id,
    )

    def _progress(scanned, total):
        scan["scanned"] = scanned
        scan["total"] = total

    def _run():
        set_request_id(scan_request_id)
        try:
            result = scan_subnet(cidr, progress_cb=_progress)
            scan["total"] = result.get("total", scan.get("total", 0))
            scan["scanned"] = result.get("total", 0)
            scan["found"] = result.get("found", [])
            scan["alive"] = result.get("alive", 0)
            scan["alive_ips"] = result.get("alive_ips", [])
            scan["hint"] = result.get("hint")
            scan["error"] = result.get("error")
            scan["status"] = "done" if not result.get("error") else "error"
            for detected in scan["found"]:
                device_type = str(detected.get("type") or "unknown").lower()
                if device_type not in {"bitaxe", "braiins", "cgminer"}:
                    device_type = "unknown"
                emit_event(
                    "fleet.discovery.device_found",
                    correlation_id=scan_request_id,
                    tenant_id=tenant_id,
                    scan_id=scan_id,
                    device_type=device_type,
                )
            rejected_reasons = result.get("rejected_reasons") or {}
            if not rejected_reasons and scan["alive"]:
                rejected_reasons = {"reachable_but_unidentified": scan["alive"]}
            for reason, rejected_count in rejected_reasons.items():
                if reason not in {
                    "auth",
                    "timeout",
                    "refused",
                    "invalid_response",
                    "unreachable",
                    "reachable_but_unidentified",
                }:
                    continue
                emit_event(
                    "fleet.discovery.device_rejected",
                    correlation_id=scan_request_id,
                    tenant_id=tenant_id,
                    scan_id=scan_id,
                    reason=reason,
                    count=max(0, int(rejected_count or 0)),
                )
            emit_event(
                "fleet.discovery.finished",
                correlation_id=scan_request_id,
                tenant_id=tenant_id,
                scan_id=scan_id,
                outcome=scan["status"],
                duration_ms=max(0, int((time.time() - now) * 1000)),
                total=scan["total"],
                scanned=scan["scanned"],
                found_count=len(scan["found"]),
                alive_count=scan["alive"],
            )
            log.info(
                "[axe] scan %s (%s) done: %d/%d found",
                scan_id,
                cidr,
                len(scan["found"]),
                scan["total"],
            )
        except Exception as e:  # noqa: BLE001
            scan["error"] = str(e)
            scan["status"] = "error"
            emit_event(
                "fleet.discovery.finished",
                correlation_id=scan_request_id,
                tenant_id=tenant_id,
                scan_id=scan_id,
                outcome="error",
                duration_ms=max(0, int((time.time() - now) * 1000)),
                total=scan["total"],
                scanned=scan["scanned"],
                found_count=len(scan["found"]),
                alive_count=scan["alive"],
            )
            log.error("[axe] scan %s failed: %s", scan_id, e)
        finally:
            clear_request_id()

    t = threading.Thread(target=_run, daemon=True, name=f"axe-scan-{scan_id}")
    t.start()

    return (
        jsonify(
            {"success": True, "scan_id": scan_id, "cidr": cidr, "status": "running"}
        ),
        202,
    )


@axe_fleet_bp.route("/scan/<scan_id>", methods=["GET"])
@require_tenant
@_role_required("viewer")
def scan_status(scan_id: str, tenant_id: str = ""):
    """Poll progress/results of a scan. Tenant-scoped read."""
    with _scans_lock:
        scan = _scans.get(scan_id)
    if not scan or scan.get("tenant_id", "") != tenant_id:
        return jsonify({"error": "scan not found"}), 404
    return jsonify({"scan": scan})


# ── Connectivity diagnostic endpoint ─────────────────────────────────────


@axe_fleet_bp.route("/diagnose/<path:ip_or_host>", methods=["GET"])
@_require_local_or_session
def diagnose_device(ip_or_host: str):
    """Run a full connectivity diagnostic against a device IP/hostname.

    Returns a comprehensive JSON result with:
      - ip, port, dns_resolution, http_connect, api_response
      - http_status, elapsed_ms, error_type, error_detail
      - device_info if connected successfully (model, firmware, hostname, hashrate)

    This endpoint does NOT require the device to be registered.
    Use it to test connectivity BEFORE adding a device.

    Example:
      GET /api/axe-fleet/diagnose/192.168.1.100
      GET /api/axe-fleet/diagnose/192.168.1.50?port=8080
    """
    # NOTE: `port` is accepted for backward compatibility with the legacy
    # Bitaxe-only endpoint but is IGNORED — diagnose_host() always probes
    # AxeOS HTTP :80 and cgminer TCP :4028.
    port = request.args.get("port", 80, type=int)
    try:
        from axe_fleet.cloud_egress import private_target_on_cloud
        from .scanner import diagnose_host as _diagnose_host

        if private_target_on_cloud(ip_or_host)[0]:
            return (
                jsonify(
                    {
                        "ip": ip_or_host,
                        "port": port,
                        "is_cloud": True,
                        "reachable": False,
                        "error": True,
                        "error_type": "CLOUD_PRIVATE_TARGET",
                        "code": "CLOUD_PRIVATE_TARGET",
                        "error_detail": "Este dashboard está na nuvem e não alcança IPs da LAN. Use o AGENTE LOCAL (Fleet → CONNECT AGENT) ou adicione o IP para o agente sondar.",
                    }
                ),
                400,
            )
        # Unified diagnosis: AxeOS HTTP (:80) + cgminer TCP (:4028) with
        # per-protocol flags so the onboarding wizard can render a
        # step-by-step connectivity report (DNS → Bitaxe → cgminer).
        result = _diagnose_host(ip_or_host)
        result["port"] = port
        return jsonify(result)
    except Exception as e:
        return jsonify(
            {
                "ip": ip_or_host,
                "port": port,
                "error": True,
                "error_type": "EXCEPTION",
                "error_detail": str(e),
                "reachable": False,
            }
        )


# ── Lightweight firmware detection endpoint ──────────────────────────────


@axe_fleet_bp.route("/detect/<path:ip_or_host>", methods=["GET"])
@_require_local_or_session
@require_tenant
@_role_required("viewer")
def detect_firmware_endpoint(ip_or_host: str, tenant_id: str = ""):
    """Quick firmware detection via ``detect_firmware()``.

    Lighter than /diagnose — calls only the firmware detector (REST APIs +
    cgminer fingerprint), no TCP connectivity scan or per-protocol flags.
    Returns the raw detector result for fast firmware preview.

    The endpoint is restricted to an authenticated operator and validates the
    target before any network I/O. The device does not need to be registered.

    Example:
      GET /api/axe-fleet/detect/192.168.1.200

    Returns:
      {
        "firmware": "braiins" | "axeos" | "cgminer" | "unknown",
        "adapter_type": "braiins" | "bitaxe" | "cgminer" | "unknown",
        "version": "...",
        "model": "...",
        "capabilities": {...},
        "reachable": bool
      }
    """
    try:
        from core.registry.detector import detect_firmware, resolve_private_target

        from config import is_cloud_deploy
        from .scanner import is_private_ip

        target = resolve_private_target(ip_or_host)
        if is_cloud_deploy() and is_private_ip(target):
            return (
                jsonify(
                    {
                        "firmware": "unknown",
                        "reachable": False,
                        "is_cloud": True,
                        "error": "private LAN IP unreachable from cloud deploy",
                    }
                ),
                400,
            )
        result = detect_firmware(target)
        return jsonify(result)
    except ValueError as e:
        return jsonify({"error": str(e), "reachable": False}), 400
    except Exception as e:
        return jsonify(
            {
                "firmware": "unknown",
                "adapter_type": "unknown",
                "version": "",
                "model": "",
                "capabilities": {},
                "reachable": False,
                "error": str(e),
            }
        )


# ── Remote Access (Tailscale) ──────────────────────────────────────────


@axe_fleet_bp.route("/remote/status", methods=["GET"])
@require_tenant
@_role_required("viewer")
def remote_status(tenant_id: str = ""):
    """Get Tailscale remote access status for the host.
    Checks local tailscale daemon and returns connection info.
    """
    from services.tailscale_adapter import get_local_status

    status = get_local_status()
    return jsonify({"remote_access": status})


@axe_fleet_bp.route("/remote/health", methods=["GET"])
@require_tenant
@_role_required("viewer")
def remote_health(tenant_id: str = ""):
    """Full remote health check: tailscale status + Axe Fleet reachability.
    Returns a combined health payload.
    """
    from services.tailscale_adapter import get_local_status, diagnose_connection

    ts = get_local_status()
    health = {
        "tailscale": ts,
        "fleet": {
            "total_devices": 0,
            "reachable": 0,
            "unreachable": 0,
        },
        "overall": "offline",
        "errors": [],
    }

    if not ts["connected"]:
        health["errors"].append("Tailscale not connected")
        return jsonify(health)

    # Test reachability of registered devices (tenant-scoped — the remote
    # panel must never probe or expose another tenant's miners).
    if _registry:
        devices = _registry.list_devices(tenant_id=tenant_id)
        reachable = 0
        for d in devices:
            diag = diagnose_connection(d["ip_address"], timeout=3)
            if diag.get("reachable"):
                reachable += 1
        health["fleet"] = {
            "total_devices": len(devices),
            "reachable": reachable,
            "unreachable": len(devices) - reachable,
        }

    health["overall"] = "online" if not health["errors"] else "degraded"
    return jsonify(health)


@axe_fleet_bp.route("/remote/devices", methods=["GET"])
@require_tenant
@_role_required("viewer")
def remote_devices(tenant_id: str = ""):
    """List devices reachable via the tailnet.
    Only returns devices that respond to ping.
    Uses optional Tailscale API key from settings for enhanced info.
    """
    from services.tailscale_adapter import get_local_status

    ts = get_local_status()
    result = {
        "tailscale": ts,
        "devices": [],
        "count": 0,
    }

    if not ts["connected"]:
        return jsonify(result)

    if _registry:
        for d in _registry.list_devices(tenant_id=tenant_id):
            from services.tailscale_adapter import diagnose_connection

            diag = diagnose_connection(d["ip_address"], timeout=3)
            entry = {
                "id": d.get("id", ""),
                "name": d.get("name", ""),
                "ip": d.get("ip_address", ""),
                "model": d.get("model", ""),
                "status": d.get("status", "OFFLINE"),
                "reachable": diag.get("reachable", False),
                "latency_ms": diag.get("elapsed_ms"),
            }
            result["devices"].append(entry)

    result["count"] = len(result["devices"])
    return jsonify(result)


@axe_fleet_bp.route("/remote/test-connection", methods=["POST"])
@require_tenant
@_role_required("member")
def remote_test_connection(tenant_id: str = ""):
    """Run a full remote connectivity test suite.
    Returns per-test results with pass/fail and timing.
    """
    from services.tailscale_adapter import get_local_status, diagnose_connection

    data = request.get_json(silent=True) or {}
    target_ip = data.get("target_ip", "")

    tests = []

    # Test 1: Local tailscale daemon
    ts = get_local_status()
    tests.append(
        {
            "name": "Tailscale daemon",
            "passed": ts["connected"],
            "detail": (
                f"IP: {ts['ip']}, Hostname: {ts['hostname']}"
                if ts["connected"]
                else ts.get("error", "not running")
            ),
        }
    )

    # Test 2: Host self-reachability
    if ts["ip"]:
        self_test = diagnose_connection(ts["ip"], timeout=5)
        tests.append(
            {
                "name": "Local dashboard reachability",
                "passed": self_test["reachable"],
                "detail": (
                    f"{self_test.get('elapsed_ms', 'N/A')}ms"
                    if self_test["reachable"]
                    else self_test.get("error", "unreachable")
                ),
            }
        )

    # Test 3: Target IP (optional, e.g. another tailnet device)
    if target_ip:
        target_test = diagnose_connection(target_ip, timeout=5)
        tests.append(
            {
                "name": f"Remote target {target_ip}",
                "passed": target_test["reachable"],
                "detail": (
                    f"{target_test.get('elapsed_ms', 'N/A')}ms"
                    if target_test["reachable"]
                    else target_test.get("error", "unreachable")
                ),
            }
        )

    # Test 4: Registered devices (tenant-scoped)
    if _registry:
        devices = _registry.list_devices(tenant_id=tenant_id)
        reachable_count = 0
        for d in devices:
            diag = diagnose_connection(d["ip_address"], timeout=3)
            if diag.get("reachable"):
                reachable_count += 1
        tests.append(
            {
                "name": f"Fleet devices ({len(devices)} total)",
                "passed": reachable_count == len(devices),
                "detail": f"{reachable_count}/{len(devices)} reachable",
            }
        )

    all_passed = all(t["passed"] for t in tests)
    return jsonify(
        {
            "success": all_passed,
            "overall": "passed" if all_passed else "failed",
            "tests": tests,
            "checked_at": int(time.time()),
        }
    )


# ── Power Plugs (Tuya Smart Plugs) ────────────────────────────────────────


def _get_tuya_credentials(tenant_id: str = "") -> dict:
    """Read only this tenant's Tuya credentials.

    ``services.settings`` keeps named tenants isolated in ``tenant_settings``
    and decrypts the credential values on read. Environment values remain a
    self-host convenience for the default tenant only; inheriting the
    operator's environment into a named tenant would permit cross-account
    control of physical plugs.
    """
    from services.settings import is_default_tenant, load_settings

    s = load_settings(tenant_id)
    if is_default_tenant(tenant_id):
        access_id = os.environ.get("TUYA_ACCESS_ID", "") or s.get("tuya_access_id", "")
        access_secret = os.environ.get("TUYA_ACCESS_SECRET", "") or s.get(
            "tuya_access_secret", ""
        )
        region = os.environ.get("TUYA_REGION", "") or s.get("tuya_region", "us")
        uid = os.environ.get("TUYA_UID", "") or s.get("tuya_uid", "")
    else:
        access_id = s.get("tuya_access_id", "")
        access_secret = s.get("tuya_access_secret", "")
        region = s.get("tuya_region", "us")
        uid = s.get("tuya_uid", "")
    return {
        "access_id": access_id,
        "access_secret": access_secret,
        "region": region,
        "uid": uid,
    }


@axe_fleet_bp.route("/power-plugs", methods=["GET"])
@require_tenant
@_role_required("viewer")
def list_power_plugs(tenant_id: str = ""):
    """List all Tuya smart plugs associated with the user account.
    Credentials from settings DB or environment variables.
    """
    from services.tuya_adapter import TuyaCloudAdapter

    creds = _get_tuya_credentials(tenant_id)
    if not creds.get("access_id") or not creds.get("access_secret"):
        return jsonify(
            {
                "plugs": [],
                "count": 0,
                "configured": False,
                "message": "Tuya credentials not configured. Add TUYA_ACCESS_ID and TUYA_ACCESS_SECRET in Settings.",
            }
        )

    adapter = TuyaCloudAdapter()
    devices = adapter.list_devices(**creds)
    return jsonify(
        {
            "plugs": devices,
            "count": len(devices),
            "configured": True,
        }
    )


@axe_fleet_bp.route("/power-plugs/save-credentials", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def save_tuya_credentials(tenant_id: str = ""):
    """Save Tuya Cloud credentials to the settings DB.
    Body (JSON):
      - access_id (str, required)
      - access_secret (str, required)
      - region (str, optional, default 'us')
      - uid (str, optional)
    """
    data, error = _request_json_object()
    if error:
        return error
    values, error_message = _validated_tuya_values(data, require_credentials=True)
    if error_message:
        return (
            jsonify({"success": False, "error": error_message}),
            400,
        )
    access_id = values["access_id"]
    access_secret = values["access_secret"]
    region = values["region"]
    uid = values.get("uid", "")

    from services.tuya_adapter import TuyaCloudAdapter

    adapter = TuyaCloudAdapter()
    validation = adapter.validate_credentials(
        access_id=access_id, access_secret=access_secret, region=region
    )
    if not validation.get("valid"):
        safe_error = _safe_control_error(
            validation.get("error", "invalid credentials"),
            access_id,
            access_secret,
            uid,
        )
        return jsonify({"success": False, "error": safe_error})

    try:
        from services.settings import save_setting

        pairs = [
            ("tuya_access_id", access_id),
            ("tuya_access_secret", access_secret),
            ("tuya_region", region),
        ]
        if uid:
            pairs.append(("tuya_uid", uid))
        if not all(save_setting(key, value, tenant_id) for key, value in pairs):
            raise RuntimeError("failed to persist Tuya credentials")
        log.info("[tuya] credentials saved (region=%s)", region)
        _log_audit(
            tenant_id,
            "fleet.tuya_credentials_saved",
            details={"region": region, "uid_configured": bool(uid)},
        )
        return jsonify(
            {"success": True, "valid": True, "uid": validation.get("uid", uid)}
        )
    except Exception as e:
        safe_error = _safe_control_error(e, access_id, access_secret, uid)
        log.error("[tuya] failed to save credentials: %s", safe_error)
        return (
            jsonify({"success": False, "error": f"failed to save: {safe_error}"}),
            500,
        )


@axe_fleet_bp.route("/power-plugs/validate", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def validate_tuya_credentials(tenant_id: str = ""):
    """Validate Tuya credentials without listing devices.
    Body (JSON, optional): override stored credentials.
    """
    from services.tuya_adapter import TuyaCloudAdapter

    data, error = _request_json_object()
    if error:
        return error
    overrides, error_message = _validated_tuya_values(data, require_credentials=False)
    if error_message:
        return jsonify({"valid": False, "error": error_message}), 400
    creds = _get_tuya_credentials(tenant_id)
    # Allow override from request body
    for field in ("access_id", "access_secret", "region"):
        if field in overrides:
            creds[field] = overrides[field]

    if not creds.get("access_id") or not creds.get("access_secret"):
        return jsonify({"valid": False, "error": "missing credentials"})

    adapter = TuyaCloudAdapter()
    result = adapter.validate_credentials(**creds)
    public_result = dict(result) if isinstance(result, dict) else {"valid": False}
    if public_result.get("error"):
        public_result["error"] = _safe_control_error(
            public_result["error"], *creds.values()
        )
    _log_audit(
        tenant_id,
        "fleet.tuya_credentials_validated",
        details={
            "valid": bool(public_result.get("valid")),
            "region": creds.get("region", ""),
        },
    )
    return jsonify(public_result)


def _execute_guarded_plug_command(plug_id: str, method: str, tenant_id: str):
    """Validate, dry-run, confirm, and dispatch a physical plug command."""
    normalized_plug_id, error_message = _valid_target_id(plug_id, "plug_id")
    if error_message:
        return jsonify({"success": False, "error": error_message}), 400
    data, error = _request_json_object()
    if error:
        return error
    dry_run = data.get("dry_run", True)
    if not isinstance(dry_run, bool):
        return jsonify({"success": False, "error": "dry_run must be a boolean"}), 400
    if dry_run:
        configured = bool(_get_tuya_credentials(tenant_id).get("access_id"))
        _log_audit(
            tenant_id,
            "fleet.plug_command_dry_run",
            target=normalized_plug_id,
            details={"command": method, "configured": configured},
        )
        return jsonify(
            {
                "success": True,
                "dry_run": True,
                "plug_id": normalized_plug_id,
                "command": method,
                "configured": configured,
            }
        )
    from services.safety_policy import can_execute_physical_command

    if not can_execute_physical_command():
        _log_audit(
            tenant_id,
            "fleet.plug_command_blocked",
            target=normalized_plug_id,
            details={"command": method, "reason": "deployment_policy_disabled"},
        )
        return (
            jsonify(
                {
                    "success": False,
                    "error": "physical commands are disabled by deployment policy",
                    "code": "PHYSICAL_COMMANDS_DISABLED",
                    "read_only": True,
                }
            ),
            503,
        )
    confirmation = _operational_confirmation_response(
        normalized_plug_id, method, tenant_id, {}
    )
    if confirmation is not None:
        return confirmation
    return _execute_plug_command(normalized_plug_id, method, tenant_id=tenant_id)


@axe_fleet_bp.route("/power-plugs/<plug_id>/on", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def power_plug_on(plug_id: str, tenant_id: str = ""):
    """Turn a Tuya smart plug ON."""
    return _execute_guarded_plug_command(plug_id, "power_on", tenant_id)


@axe_fleet_bp.route("/power-plugs/<plug_id>/off", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def power_plug_off(plug_id: str, tenant_id: str = ""):
    """Turn a Tuya smart plug OFF."""
    return _execute_guarded_plug_command(plug_id, "power_off", tenant_id)


@axe_fleet_bp.route("/power-plugs/<plug_id>/toggle", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def power_plug_toggle(plug_id: str, tenant_id: str = ""):
    """Toggle a Tuya smart plug ON/OFF."""
    return _execute_guarded_plug_command(plug_id, "toggle", tenant_id)


@axe_fleet_bp.route("/power-plugs/<plug_id>/status", methods=["GET"])
@require_tenant
@_role_required("viewer")
def power_plug_status(plug_id: str, tenant_id: str = ""):
    """Get current status of a specific Tuya plug."""
    from services.tuya_adapter import TuyaCloudAdapter

    creds = _get_tuya_credentials(tenant_id)
    if not creds.get("access_id") or not creds.get("access_secret"):
        return jsonify({"success": False, "error": "Tuya credentials not configured"})

    adapter = TuyaCloudAdapter()
    result = adapter.get_status(plug_id, **creds)
    return jsonify(result)


# Background power-cycle task store
_power_cycle_tasks: dict = {}
_power_cycle_lock = threading.Lock()
_ACTIVE_POWER_CYCLE_STATUSES = frozenset(
    {"pending", "turning_off", "waiting", "turning_on"}
)


def _find_active_power_cycle(
    tenant_id: str, device_id: str, plug_id: str
) -> dict | None:
    """Return a conflicting in-flight cycle for the same miner or plug."""
    for task in _power_cycle_tasks.values():
        if task.get("tenant_id") != tenant_id:
            continue
        if task.get("status") not in _ACTIVE_POWER_CYCLE_STATUSES:
            continue
        if task.get("device_id") == device_id or task.get("plug_id") == plug_id:
            return task
    return None


@axe_fleet_bp.route("/miners/<device_id>/power-cycle", methods=["POST"])
@_require_local_or_session
@require_tenant
@_role_required("member")
def miner_power_cycle(device_id: str, tenant_id: str = ""):
    """Power-cycle a miner: turn plug OFF, wait, turn ON.
    Runs asynchronously in a background thread so the request returns
    immediately. Poll /power-cycle/status/<task_id> for progress.

    Requires:
      - Miner must be registered in Axe Fleet
      - A Tuya smart plug must be associated with this miner

    Body (JSON):
      - plug_id (str, required): Tuya plug to cycle
      - off_seconds (int, optional): seconds to stay off, default 10
      - confirmation_token (str, required after prepare): server-issued token
      - dry_run (bool, optional): validates without changing power state
    """
    data, error = _request_json_object()
    if error:
        return error
    plug_id, error_message = _valid_target_id(data.get("plug_id"), "plug_id")
    if error_message:
        return jsonify({"success": False, "error": error_message}), 400
    off_seconds = data.get("off_seconds", 10)
    if isinstance(off_seconds, bool) or not isinstance(off_seconds, int):
        return (
            jsonify({"success": False, "error": "off_seconds must be an integer"}),
            400,
        )
    if not 5 <= off_seconds <= 60:
        return (
            jsonify(
                {"success": False, "error": "off_seconds must be between 5 and 60"}
            ),
            400,
        )
    dry_run = data.get("dry_run", True)
    if not isinstance(dry_run, bool):
        return jsonify({"success": False, "error": "dry_run must be a boolean"}), 400

    if _registry is None:
        return jsonify({"success": False, "error": "registry not initialized"}), 500
    device = _registry.get_device(device_id, tenant_id=tenant_id)
    if not device:
        return jsonify({"success": False, "error": "miner not found"}), 404

    creds = _get_tuya_credentials(tenant_id)
    if not creds.get("access_id") or not creds.get("access_secret"):
        return (
            jsonify({"success": False, "error": "Tuya credentials not configured"}),
            503,
        )

    parameters = {"plug_id": plug_id, "off_seconds": off_seconds}
    with _power_cycle_lock:
        active_task = _find_active_power_cycle(tenant_id, device_id, plug_id)
    if active_task:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "power-cycle already in progress",
                    "task_id": active_task["id"],
                }
            ),
            409,
        )

    if dry_run:
        _log_audit(
            tenant_id,
            "fleet.power_cycle_dry_run",
            target=device_id,
            details=parameters,
        )
        return jsonify({"success": True, "dry_run": True, **parameters})

    from services.safety_policy import can_execute_physical_command

    if not can_execute_physical_command():
        _log_audit(
            tenant_id,
            "fleet.power_cycle_blocked",
            target=device_id,
            details={"reason": "deployment_policy_disabled"},
        )
        return (
            jsonify(
                {
                    "success": False,
                    "error": "physical commands are disabled by deployment policy",
                    "code": "PHYSICAL_COMMANDS_DISABLED",
                    "read_only": True,
                }
            ),
            503,
        )

    confirmation = _operational_confirmation_response(
        device_id, "power_cycle", tenant_id, parameters
    )
    if confirmation is not None:
        return confirmation

    # Deduplicate again inside the same critical section used to create the
    # task. The confirmation token remains one-time even when two clients race.
    task_id = uuid.uuid4().hex[:12]
    task = {
        "id": task_id,
        "tenant_id": tenant_id,
        "device_id": device_id,
        "plug_id": plug_id,
        "status": "pending",
        "steps": [],
        "error": None,
        "created_at": int(time.time()),
    }
    with _power_cycle_lock:
        active_task = _find_active_power_cycle(tenant_id, device_id, plug_id)
        if active_task:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "power-cycle already in progress",
                        "task_id": active_task["id"],
                    }
                ),
                409,
            )
        _power_cycle_tasks[task_id] = task

    _log_audit(
        tenant_id,
        "fleet.power_cycle_started",
        target=device_id,
        details={"plug_id": plug_id, "off_seconds": off_seconds, "task_id": task_id},
    )

    def _run():
        from services.tuya_adapter import TuyaCloudAdapter as _TCA

        _adapter = _TCA()
        try:
            # Step 1: OFF
            task["status"] = "turning_off"
            off_r = _adapter.power_off(plug_id, **creds)
            if not off_r.get("success"):
                task["status"] = "failed"
                task["error"] = "power-off failed: " + _safe_control_error(
                    off_r.get("error"), *creds.values()
                )
                _audit_power_action(
                    device_id, "power_cycle", False, task["error"], tenant_id=tenant_id
                )
                return
            task["steps"].append("off")
            log.info("[power-cycle] %s → OFF (task %s)", device_id, task_id)

            # Step 2: Wait
            task["status"] = "waiting"
            log.info("[power-cycle] waiting %ds (task %s)", off_seconds, task_id)
            time.sleep(off_seconds)

            # Step 3: ON
            task["status"] = "turning_on"
            on_r = _adapter.power_on(plug_id, **creds)
            if not on_r.get("success"):
                task["status"] = "failed"
                task["error"] = "power-on failed: " + _safe_control_error(
                    on_r.get("error"), *creds.values()
                )
                _audit_power_action(
                    device_id, "power_cycle", False, task["error"], tenant_id=tenant_id
                )
                return
            task["steps"].append("on")
            log.info("[power-cycle] %s → ON (task %s)", device_id, task_id)

            task["status"] = "completed"
            _audit_power_action(
                device_id,
                "power_cycle",
                True,
                f"cycled via plug {plug_id} ({off_seconds}s off)",
                tenant_id=tenant_id,
            )
        except Exception as e:
            task["status"] = "failed"
            task["error"] = _safe_control_error(e, *creds.values())
            log.error("[power-cycle] task %s exception: %s", task_id, task["error"])
            _audit_power_action(
                device_id, "power_cycle", False, task["error"], tenant_id=tenant_id
            )

    t = threading.Thread(target=_run, daemon=True, name=f"pwr-cycle-{task_id}")
    t.start()

    return jsonify(
        {
            "success": True,
            "task_id": task_id,
            "status": "pending",
            "message": f"Power-cycle started. Poll /api/axe-fleet/power-cycle/status/{task_id}",
        }
    )


@axe_fleet_bp.route("/power-cycle/status/<task_id>", methods=["GET"])
@require_tenant
@_role_required("viewer")
def power_cycle_status(task_id: str, tenant_id: str = ""):
    """Get the status of an async power-cycle task."""
    with _power_cycle_lock:
        task = _power_cycle_tasks.get(task_id)
    # Tenant-scoped: another tenant's viewer must never read this task.
    if task and task.get("tenant_id", "") != tenant_id:
        task = None
    if not task:
        return jsonify({"success": False, "error": "task not found"}), 404
    return jsonify({"success": True, "task": task})


# ── Audit helpers ──────────────────────────────────────────────────────────


def _audit_power_action(
    device_id: str,
    action: str,
    success: bool,
    detail: str = "",
    *,
    tenant_id: str = "",
):
    """Log a power action to the legacy and structured audit trails."""
    try:
        conn = _get_db_internal()
        c = conn.cursor()
        c.execute(
            "INSERT INTO alert_history (ts, alert_type, device_id, severity, action_taken) "
            "VALUES (?, ?, ?, ?, ?)",
            (
                int(time.time()),
                "power_action",
                device_id,
                "INFO" if success else "WARN",
                f"[{action}] {'OK' if success else 'FAIL'}: {detail}",
            ),
        )
        conn.commit()
        conn.close()
    except Exception as e:
        log.warning("[audit] power action log error: %s", e)
    _log_audit(
        tenant_id,
        f"fleet.{action.replace(' ', '_')}",
        target=device_id,
        details={"success": success, "detail": detail[:300]},
    )


# DB path — same as app.py's DB_PATH, but with a local default
_AXE_DB_PATH = os.environ.get("DB_PATH", "data/war_room.sqlite")


def _get_db_internal():
    """Get a fresh SQLite connection for internal audit logging.
    Uses the same DB_PATH as the main app (from env or default)."""
    conn = sqlite3.connect(_AXE_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _execute_plug_command(plug_id: str, method: str, tenant_id: str = "") -> tuple:
    """Execute a power plug command with consistent error handling."""
    from services.tuya_adapter import TuyaCloudAdapter
    from services.safety_policy import can_execute_physical_command

    # Defense in depth for internal callers that bypass the HTTP dry-run and
    # confirmation wrapper.
    if not can_execute_physical_command():
        return (
            jsonify(
                {
                    "success": False,
                    "error": "physical commands are disabled by deployment policy",
                    "code": "PHYSICAL_COMMANDS_DISABLED",
                    "read_only": True,
                }
            ),
            503,
        )

    from services import operation_ledger

    creds = _get_tuya_credentials(tenant_id)
    if not creds.get("access_id") or not creds.get("access_secret"):
        return (
            jsonify({"success": False, "error": "Tuya credentials not configured"}),
            200,
        )

    adapter = TuyaCloudAdapter()
    fn = getattr(adapter, method, None)
    if not fn:
        return jsonify({"success": False, "error": f"unknown method: {method}"}), 400

    operation = operation_ledger.claim_operation(
        tenant_id, "physical_command", plug_id, method, {}
    )
    operation_id = operation["operation_id"]
    try:
        result = fn(plug_id, **creds)
    except Exception:
        operation_ledger.update_operation(
            operation_id,
            state="unknown",
            ack_state="unknown",
            reconciliation_state="unknown",
            safe_result={"error": "power provider transport failure"},
        )
        raise
    public_result = dict(result) if isinstance(result, dict) else {"success": False}
    if public_result.get("error"):
        public_result["error"] = _safe_control_error(
            public_result["error"], *creds.values()
        )
    _audit_power_action(
        plug_id,
        method.replace("_", " "),
        bool(public_result.get("success")),
        str(public_result.get("error", "")),
        tenant_id=tenant_id,
    )
    acknowledged = bool(public_result.get("success"))
    operation_ledger.update_operation(
        operation_id,
        state="acknowledged" if acknowledged else "rejected",
        ack_state="acknowledged" if acknowledged else "rejected",
        reconciliation_state="pending" if acknowledged else "failed",
        safe_result={
            "success": acknowledged,
            "error": str(public_result.get("error") or "")[:160],
        },
    )
    public_result.update(
        {
            "operation_id": operation_id,
            "ack": {
                "state": "acknowledged" if acknowledged else "rejected",
                "source": "tuya",
            },
            "reconciliation": {"state": "pending" if acknowledged else "failed"},
        }
    )
    return jsonify(public_result)


# ── Onboarding ────────────────────────────────────────────────────────────


@axe_fleet_bp.route("/remote/onboarding", methods=["GET"])
@require_tenant
@_role_required("viewer")
def remote_onboarding(tenant_id: str = ""):
    """Return a structured onboarding checklist for remote access setup.
    Returns JSON with steps, status, and instructions.
    """
    from services.tailscale_adapter import get_local_status

    ts = get_local_status()

    steps = [
        {
            "id": "tailscale_install",
            "label": "Instalar Tailscale no host",
            "done": ts["tailscale_installed"],
            "instructions": "Instale o Tailscale na máquina host: https://tailscale.com/download",
        },
        {
            "id": "tailscale_login",
            "label": "Fazer login no Tailscale",
            "done": ts["connected"],
            "instructions": "Rode 'tailscale up' e autentique com sua conta Tailscale",
        },
        {
            "id": "tailnet_connect",
            "label": "Conectar dispositivos ao mesmo tailnet",
            "done": ts["connected"],
            "instructions": f"Instale o Tailscale no celular/notebook e faça login com a mesma conta. IP do host: {ts['ip'] or 'N/A'}",
        },
        {
            "id": "dashboard_reachable",
            "label": "Dashboard acessível via tailnet",
            "done": False,
            "instructions": (
                f"Abra http://{ts['ip']}:8765 do celular/notebook para verificar o acesso remoto"
                if ts["ip"]
                else "Conecte o Tailscale primeiro"
            ),
        },
        {
            "id": "tuya_configured",
            "label": "Tomadas Tuya configuradas",
            "done": bool(_get_tuya_credentials(tenant_id).get("access_id")),
            "instructions": "Adicione as credenciais Tuya Cloud (Access ID, Secret, Region) em Settings ou no .env",
        },
    ]

    # Update step 4 status
    if ts["ip"]:
        from services.tailscale_adapter import diagnose_connection

        diag = diagnose_connection(ts["ip"], timeout=3)
        steps[3]["done"] = diag["reachable"]
        if steps[3]["done"]:
            steps[3]["instructions"] = "Dashboard is reachable via tailnet ✓"

    all_done = all(s["done"] for s in steps)

    # FLEET audit G3: what the user can actually DO remotely vs Tailscale's
    # constraints. Rendered by the REMOTE ACCESS panel so expectations are
    # set before the user wires everything up (honest scope, no surprises).
    # pt-BR — the whole dashboard UI is Portuguese, and G3's goal is an
    # explanatory tutorial the user actually reads.
    scope = [
        "Monitorar a frota, telemetria (temp/hashrate/ping) e alertas de qualquer lugar do tailnet",
        "Executar comandos nos devices (restart / identify / pause) e power-cycle via tomadas Tuya",
        "Alterar configurações do miner (frequência / voltagem) quando o firmware suportar",
        "Abrir o dashboard completo (Live Mining, Probability, Hash Market, AI Operator) remotamente",
    ]
    limitations = [
        "O Tailscale só alcança devices do seu tailnet — o host e seu celular/notebook precisam usar a mesma conta Tailscale",
        "Acesso remoto exige o host LIGADO e o Tailscale conectado (sem relay na nuvem para o próprio dashboard)",
        "Comandos nos devices exigem um JWT válido (login) ou sessão autenticada — estar no tailnet sozinho não libera comandos; IP público na internet não libera",
        "Os miners precisam estar alcançáveis pela rede do host (o Tailscale conecta o controle, não o firewall LAN de cada miner)",
        "Sem DNS/HTTPS público: o acesso é pelo IP do tailnet (ex.: http://100.x.x.x:8765), não por domínio",
        "Frotas grandes podem ter polling mais lento: os probes de latência são cacheados por IP (TTL 30s)",
    ]

    return jsonify(
        {
            "onboarding_complete": all_done,
            "progress": f"{sum(1 for s in steps if s['done'])}/{len(steps)}",
            "steps": steps,
            "remote_ip": ts.get("ip"),
            "remote_hostname": ts.get("hostname"),
            "scope": scope,
            "limitations": limitations,
        }
    )


# ── Helpers ─────────────────────────────────────────────────────────────


def _fleet_dispatch_refusal(decision, device_id: str, command: str, tenant_id: str):
    """Refuse before the connector or the agent queue. Hardware is not touched."""

    code = getattr(decision, "code", "") or ""
    if code == "SAMPLE_STALE":
        body = {
            "success": False,
            "error": "A fresh telemetry sample is required before this command.",
            "reason": "sample_stale",
            "code": code,
        }
        status = 409
    elif code == "AUDIT_FAILED":
        body = {
            "success": False,
            "error": "The command audit could not be recorded.",
            "reason": "audit_failed",
            "code": code,
        }
        status = 503
    elif code in ("PHYSICAL_COMMANDS_DISABLED", "AUTONOMOUS_COMMANDS_DISABLED"):
        body = {
            "success": False,
            "error": (
                "physical commands are disabled by deployment policy"
                if code == "PHYSICAL_COMMANDS_DISABLED"
                else "autonomous commands are disabled by deployment policy"
            ),
            "code": code,
            "read_only": True,
        }
        status = 503
    elif code == "CONFIRMATION_REJECTED":
        _log_audit(
            tenant_id,
            "fleet.command_confirmation_rejected",
            target=device_id,
            details={"command": command, "reason": "invalid_or_expired"},
        )
        body = {
            "success": False,
            "error": "invalid, expired, or already used confirmation",
        }
        status = 409
    else:
        body = {
            "success": False,
            "error": "A one-time human confirmation is required before this command.",
            "code": code or "CONFIRMATION_REQUIRED",
            "requires_confirmation": True,
        }
        status = 403
    return jsonify(body), status


def _execute_device_command(device_id: str, command: str, tenant_id: str = None):
    """Execute a command on a device. Shared by restart/identify endpoints.

    SaaS agent model: when the device is agent_managed (polled by the user's
    LOCAL agent), the command cannot be executed from the cloud — it is
    ENQUEUED so the agent pulls and runs it on the home LAN.

    ``tenant_id`` (Issue #178): explicit tenant for BACKGROUND callers (the
    Auto-Pilot autonomous pass runs in the poll thread with NO request
    context — _get_tenant_id() would raise there). Falls back to the request
    tenant when None."""
    tid = tenant_id or _get_tenant_id()
    device = _registry.get_device(device_id, tenant_id=tid)
    if not device:
        return jsonify({"error": "device not found"}), 404

    caps = device.get("capabilities", {})
    if not caps.get(command):
        return jsonify({"error": f"'{command}' not supported by this device"}), 400

    from services.safety_policy import can_execute_physical_command

    # Central enforcement point shared by Fleet HTTP routes, accepted
    # recommendations and the background Auto-Pilot executor.
    if not can_execute_physical_command():
        _log_audit(
            tid,
            "fleet.command_blocked",
            target=device_id,
            details={"command": command, "reason": "deployment_policy_disabled"},
        )
        return (
            jsonify(
                {
                    "success": False,
                    "error": "physical commands are disabled by deployment policy",
                    "code": "PHYSICAL_COMMANDS_DISABLED",
                    "read_only": True,
                }
            ),
            503,
        )

    core_device = _fleet_device_for_safety(device, tid)
    safety_result = _safety_engine.validate_command(core_device, command)
    if not safety_result.allowed:
        return _safety_block_response(
            device_id,
            command,
            tid,
            safety_result.reason or "SafetyEngine blocked action",
        )

    from services.command_gate import (
        authorize_adapter_dispatch,
        observed_at_from_device,
    )

    from flask import has_request_context

    in_request = has_request_context()
    token = None
    if in_request:
        body = request.get_json(silent=True)
        if isinstance(body, dict):
            token = body.get("confirmation_token")
    observed_at = observed_at_from_device(device)
    latest_fn = getattr(type(_registry), "_latest_telemetry_by_device", None)
    if not observed_at and callable(latest_fn):
        latest = latest_fn(_registry, tid).get(device_id) or {}
        observed_at = observed_at_from_device({"telemetry": latest})
    decision = authorize_adapter_dispatch(
        source="human" if in_request else "automation",
        tenant_id=tid,
        device_id=device_id,
        command=command,
        parameters={},
        confirmation_token=token,
        observed_at=observed_at,
        require_confirmation=requires_confirmation(command),
    )
    if not decision.allowed:
        return _fleet_dispatch_refusal(decision, device_id, command, tid)

    from services import operation_ledger

    operation = operation_ledger.claim_operation(
        tid, "physical_command", device_id, command, {}
    )
    operation_id = operation["operation_id"]

    # Agent-managed → route through the command queue (agent executes locally).
    if int(device.get("agent_managed", 0) or 0):
        queued = _registry.enqueue_agent_command(device_id, command, tenant_id=tid)
        if not queued:
            operation_ledger.update_operation(
                operation_id,
                state="dispatch_failed",
                ack_state="not_received",
                reconciliation_state="unknown",
                safe_result={"error": "could not enqueue agent command"},
            )
            return jsonify({"error": "could not enqueue agent command"}), 500
        if command == "pause":
            # Issue #13: reflect the operator's intent immediately even when
            # the command runs on the home LAN — the agent's next telemetry
            # push (carrying mining_paused) confirms and self-heals any gap.
            if _registry.update_device(
                device_id, {"status": STATUS_PAUSED}, tenant_id=tid
            ):
                _mark_cache_status(device_id, tid)
        if command == "restart":
            _safety_engine.record_restart(core_device)
        _log_audit(
            tid,
            "fleet.agent_command_queued",
            target=device_id,
            details={"command": command, "cmd_id": queued.get("id")},
        )
        operation_ledger.update_operation(
            operation_id,
            state="dispatched",
            ack_state="pending",
            reconciliation_state="pending",
            provider_reference=queued.get("id") or "",
            safe_result={"queued": True, "command_id": queued.get("id")},
        )
        return jsonify(
            {
                "success": True,
                "queued": True,
                "message": f"'{command}' enviado para o agente local executar",
                "command_id": queued.get("id"),
                "operation_id": operation_id,
                "ack": {"state": "pending", "source": "local_agent"},
                "reconciliation": {"state": "pending"},
            }
        )

    try:
        conn = AxeOSConnector(device["ip_address"])
        tid = tenant_id or _get_tenant_id()
        if command == "restart":
            result = conn.restart()
            _safety_engine.record_restart(core_device)
        elif command == "identify":
            result = conn.identify()
        elif command == "pause":
            # ESP-Miner: POST /api/system/miningPause (empty body).
            result = conn.pause()
            # Reflect the committed PAUSED intent without waiting for a poll.
            # Cache publication follows any callback already in progress;
            # telemetry, not this refresh, confirms the physical post-state.
            if _registry.update_device(
                device_id, {"status": STATUS_PAUSED}, tenant_id=tid
            ):
                _mark_cache_status(device_id, tid)
        elif command == "resume":
            # ESP-Miner: POST /api/system/miningResume (empty body).
            result = conn.resume()
            # Re-poll right away: the device decides ONLINE/IDLE by its real
            # hashrate (a paused device only leaves PAUSED when it hashes).
            try:
                tel = conn.extract_telemetry()
            except AxeOSConnectorError:
                tel = {}
            if tel:
                new_st = derive_device_status(tel)
                if _registry.update_device(
                    device_id, {"status": new_st}, tenant_id=tid
                ):
                    _mark_cache_status(device_id, tid)
        else:
            operation_ledger.update_operation(
                operation_id,
                state="rejected",
                ack_state="rejected",
                reconciliation_state="failed",
                safe_result={"error": f"unknown command: {command}"},
            )
            return jsonify({"error": f"unknown command: {command}"}), 400
        operation_ledger.update_operation(
            operation_id,
            state="acknowledged",
            ack_state="acknowledged",
            reconciliation_state="pending",
            safe_result={"success": True},
        )
        return jsonify(
            {
                "success": True,
                "result": result,
                "operation_id": operation_id,
                "ack": {"state": "acknowledged", "source": "axeos"},
                "reconciliation": {"state": "pending"},
            }
        )
    except AxeOSConnectorError as e:
        operation_ledger.update_operation(
            operation_id,
            state="unknown",
            ack_state="unknown",
            reconciliation_state="unknown",
            safe_result={"error": "device transport failure"},
        )
        return (
            jsonify(
                {
                    "error": str(e),
                    "operation_id": operation_id,
                    "ack": {"state": "unknown"},
                    "reconciliation": {"state": "unknown"},
                }
            ),
            503,
        )


@axe_fleet_bp.route("/health", methods=["GET"])
@require_tenant
@_role_required("viewer")
def fleet_health(tenant_id: str = ""):
    """Fleet-wide health summary with per-device health scores, capabilities,
    fleet-level averages and grouped device lists.

    Returns:
      fleet_stats:  aggregated metrics (total, online, avg_temp, total_power_w,
                    avg_health, total_hashrate_hs, best_diff, efficiency_jth)
      device_health: list of devices with health_score, capabilities, and
                     latest telemetry
      groups:       devices grouped by status (online, warning, offline)
    """
    if _registry is None:
        return jsonify({"error": "registry not initialized"}), 500
    # The registry's freshness-aware read degrades old ONLINE/HASHING rows to
    # STALE. The bare device row cannot prove current health.
    devices = _registry.list_devices(tenant_id=tenant_id, with_telemetry=True)
    quarantines = _safe_telemetry_quarantines(tenant_id)
    now = int(time.time())

    from .models import derived_efficiency_jth, infer_health_score

    total = len(devices)
    online = 0
    offline = 0
    warning = 0
    total_hashrate_hs = 0
    total_power_w = 0
    temp_sum = 0
    temp_count = 0
    health_sum = 0
    health_count = 0
    best_diff_global = 0.0
    best_diff_str_global = ""
    hashrate_lost_hs = 0
    hashrate_loss_baseline_devices = 0

    device_health_list = []
    groups = {"online": [], "warning": [], "offline": []}

    for d in devices:
        did = d["id"]
        # Reuse the batch-selected trusted sample. In particular, absence of
        # a measured sample must not trigger a per-device history fallback.
        tel = d.get("telemetry")
        tel = tel if _is_trusted_payload(tel) else {}
        status = d.get("status", "OFFLINE")
        from .models import STATUS_STALE, is_telemetry_stale

        try:
            evidence_ts = int((tel or {}).get("ts") or d.get("last_seen") or 0)
        except (TypeError, ValueError):
            evidence_ts = 0
        if (
            status in ("ONLINE", "IDLE", "HASHING")
            and evidence_ts > 0
            and is_telemetry_stale(evidence_ts, now=now)
        ):
            status = STATUS_STALE
            d["status"] = STATUS_STALE
        # WARNING keeps its bucket and warning issue, but an old sample is no
        # longer live production: it must not count as reachable hashrate.
        warning_stale = (
            status == "WARNING"
            and evidence_ts > 0
            and is_telemetry_stale(evidence_ts, now=now)
        )

        # Calculate health score
        health_score = infer_health_score(tel) if tel else 0

        # Aggregate. WARNING is intentionally its own bucket (the frontend
        # renders ONLINE/WARN/OFFLINE separately) — a degraded miner is not
        # offline. Everything else delegates to the shared reachability
        # helper (ONLINE/HASHING → online; OFFLINE/unknown → offline).
        if status == "WARNING":
            warning += 1
            groups["warning"].append(did)
        elif device_status_is_online(status):
            online += 1
            groups["online"].append(did)
        else:
            offline += 1
            groups["offline"].append(did)

        # Reachability latency (PING on the card) — only probed for
        # reachable statuses so the endpoint never blocks on dead IPs.
        latency_ms = None
        # Same SaaS guard as fleet_summary: agent_managed IPs are unreachable
        # from the cloud — probing them only burns 0.75s per device per
        # /health call. Skip (PING '—'), never mark them down because of it.
        if (
            device_status_is_online(status)
            and not warning_stale
            and not int(d.get("agent_managed", 0) or 0)
        ):
            latency_ms = _probe_miner_latency_ms(d.get("ip_address", ""))
        advice = _device_advice(status, tel, latency_ms)
        telemetry_quarantine = quarantines.get(did, {})
        if telemetry_quarantine:
            advice.append(
                "telemetry quarantined: "
                + ", ".join(telemetry_quarantine.get("fields") or [])
            )

        measured_hr = tel.get("hashrate_hs")
        reported_hr = _nonnegative_finite_int(measured_hr)
        # device_status_is_online() already counts WARNING as reachable.
        reachable = device_status_is_online(status) and not warning_stale
        # A stale non-zero sample on an OFFLINE device is last-known capacity,
        # not live production. Excluding it prevents the operational overview
        # from claiming hashrate that is no longer available.
        hr = reported_hr if reachable else 0
        one_hour_hr = _nonnegative_finite_int(tel.get("hashrate_1h"))
        baseline_hr = one_hour_hr or (reported_hr if not reachable else 0)
        if baseline_hr > 0:
            hashrate_loss_baseline_devices += 1
            hashrate_lost_hs += max(0, baseline_hr - hr)
        pw = tel.get("power_watts")
        tmp = tel.get("temperature")
        bd = (
            parse_diff_to_float(tel.get("best_diff", ""))
            if tel.get("best_diff")
            else 0.0
        )

        total_hashrate_hs += hr
        if pw:
            total_power_w += pw
        if tmp is not None:
            temp_sum += tmp
            temp_count += 1
        health_sum += health_score
        health_count += 1
        if bd > best_diff_global:
            best_diff_global = bd
            best_diff_str_global = tel.get("best_diff", "")

        # Capabilities — flattened to the supported-command array (shared
        # helper: fleet_summary must never drift from this shape again).
        supported_cmds = _caps_supported_commands(d.get("capabilities"))

        telemetry_ts = _valid_telemetry_ts(tel.get("ts"))
        uptime_seconds = tel.get("uptime_seconds")
        device_health_list.append(
            {
                "id": did,
                "name": d.get("name", ""),
                "model": d.get("model", ""),
                "manufacturer": d.get("manufacturer", ""),
                "firmware": d.get("firmware", ""),
                "firmware_version": d.get("firmware_version", ""),
                "ip_address": d.get("ip_address", ""),
                "hostname": d.get("hostname", ""),
                "status": status,
                "health_score": health_score,
                # Same per-model checks as the fleet alerts and the summary.
                "issues": _device_issues(d, status, tel)
                + (["telemetry_stale"] if warning_stale else []),
                "capabilities": supported_cmds,
                # Topology edges for the v3 fleet view. agent_managed: the
                # device is reached through this tenant's local agent.
                # pool: provider identified offline from the device's own
                # pool_url (None when the device reported no pool).
                "agent_managed": bool(int(d.get("agent_managed", 0) or 0)),
                "pool": _device_pool_detection(tel.get("pool_url")),
                "telemetry": {
                    "hashrate_hs": hr if measured_hr is not None else None,
                    "hashrate_str": _fmt_hr(hr) if measured_hr is not None else "—",
                    "last_known_hashrate_hs": (
                        reported_hr if not reachable and reported_hr > 0 else None
                    ),
                    "hashrate_loss_baseline_hs": baseline_hr or None,
                    "temperature": tmp,
                    "power_watts": pw,
                    "frequency_mhz": tel.get("frequency_mhz"),
                    "voltage_mv": tel.get("voltage_mv"),
                    "best_diff": tel.get("best_diff"),
                    "pool_diff": tel.get("pool_diff"),
                    "last_share_ts": tel.get("last_share_ts"),
                    "uptime_seconds": uptime_seconds,
                    "uptime_str": _fmt_uptime(uptime_seconds),
                    "free_heap": tel.get("free_heap"),
                    "wifi_rssi": tel.get("wifi_rssi"),
                    "shares_accepted": tel.get("shares_accepted"),
                    "shares_rejected": tel.get("shares_rejected"),
                    "shares_stale": tel.get("shares_stale"),
                    "hw_error_pct": tel.get("hw_error_pct"),
                    # Firmware value, else W ÷ TH (efficiency_calc marks CALC).
                    "efficiency_jth": derived_efficiency_jth(tel)[0],
                    "efficiency_calc": derived_efficiency_jth(tel)[1],
                    # Fase 5: expose chip/ASIC/VR temps + hashrate windows the
                    # frontend cards render. Without these the cards always show
                    # NOT AVAILABLE even when the firmware reports real values.
                    "chip_temp": tel.get("chip_temp"),
                    "vr_temp": tel.get("vr_temp"),
                    "temp_asic": tel.get("temp_asic"),
                    "temp_vreg": tel.get("temp_vreg"),
                    "hashrate_1m": tel.get("hashrate_1m"),
                    "hashrate_10m": tel.get("hashrate_10m"),
                    "hashrate_1h": tel.get("hashrate_1h"),
                    "fan_speed": tel.get("fan_speed"),
                    "fan_rpm": tel.get("fan_rpm"),
                    "stratum_status": tel.get("stratum_status", ""),
                    "pool_url": tel.get("pool_url", ""),
                    "pool_user": tel.get("pool_user", ""),
                    "expected_hashrate": tel.get("expected_hashrate"),
                    "best_session_diff": tel.get("best_session_diff"),
                    "voltage_actual_mv": tel.get("voltage_actual_mv"),
                    "current_ma": tel.get("current_ma"),
                    "ts": telemetry_ts,
                    "age_seconds": (
                        max(0, now - telemetry_ts) if telemetry_ts is not None else None
                    ),
                },
                "latency_ms": latency_ms,
                "advice": advice,
                "telemetry_quarantine": telemetry_quarantine or None,
                "last_seen": d.get("last_seen", 0),
            }
        )

    avg_temp = round(temp_sum / temp_count, 1) if temp_count > 0 else None
    avg_health = round(health_sum / health_count, 0) if health_count > 0 else 0
    efficiency_jth = (
        round(total_power_w / (total_hashrate_hs / 1e12), 2)
        if total_hashrate_hs > 0 and total_power_w > 0
        else None
    )

    return jsonify(
        {
            "fleet_stats": {
                "total_devices": total,
                "online": online,
                "warning": warning,
                "offline": offline,
                "total_hashrate_hs": total_hashrate_hs,
                "total_hashrate_str": _fmt_hr(total_hashrate_hs),
                "hashrate_lost_hs": hashrate_lost_hs,
                "hashrate_lost_str": _fmt_hr(hashrate_lost_hs),
                "hashrate_loss_baseline_devices": hashrate_loss_baseline_devices,
                "hashrate_loss_basis": "1h_or_last_known",
                "total_power_w": total_power_w,
                "avg_temperature_c": avg_temp,
                "avg_health_score": avg_health,
                "best_diff": best_diff_str_global,
                "efficiency_jth": efficiency_jth,
                # Reachable devices with an active issue (heat, low hashrate…).
                "attention": sum(
                    1
                    for item in device_health_list
                    if item["issues"] and item["status"] not in ("OFFLINE", "STALE")
                ),
            },
            "device_health": device_health_list,
            "groups": groups,
            "agent": agent_presence(tenant_id, now),
        }
    )


_POOL_HOST_LABEL_RE = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)$")
_POOL_LABEL_MAX = 64


def _strip_control_chars(value: object) -> str:
    """Drop C0/C1 control characters (and DEL) from a display string."""
    return "".join(
        ch for ch in str(value or "") if not (ord(ch) < 32 or 127 <= ord(ch) < 160)
    )


def _valid_pool_host(host: str) -> bool:
    """IPv4/IPv6 literal, or an RFC 1123 hostname whose last label is not
    all-numeric ("0", "123" are junk, not hosts)."""
    if not host or len(host) > 253:
        return False
    try:
        ipaddress.ip_address(host.strip("[]"))
        return True
    except ValueError:
        pass
    labels = host.split(".")
    if not all(_POOL_HOST_LABEL_RE.match(label) for label in labels):
        return False
    return not labels[-1].isdigit()


def _device_pool_detection(pool_url) -> dict | None:
    """Identify the pool behind one device's reported stratum URL.

    Pure lookup in the provider registry (no network). Returns None when the
    device reported no pool, or a host that is not hostname/IP-shaped, so the
    front never draws an invented or hostile edge.
    """
    if not isinstance(pool_url, str) or not pool_url.strip():
        return None
    try:
        from services.pool_intelligence import detect_provider

        det = detect_provider(_strip_control_chars(pool_url)[:2048]).to_dict()
    except Exception as e:  # noqa: BLE001 - enrichment never breaks /health
        log.debug("[health] pool detection failed: %s", e)
        return None
    host = _strip_control_chars(det.get("host")).strip()
    if not _valid_pool_host(host):
        return None
    label = (
        _strip_control_chars(det.get("label")).strip()[:_POOL_LABEL_MAX]
        or host[:_POOL_LABEL_MAX]
    )
    return {
        "provider_id": det.get("provider_id"),
        "label": label,
        "kind": det.get("kind"),
        "chain": det.get("chain"),
        "host": host,
        "has_stats_api": det.get("has_stats_api"),
    }


def _health_label(score: int) -> str:
    """Convert a health score (0-100) to a human-readable label."""
    if score >= 90:
        return "excellent"
    if score >= 70:
        return "good"
    if score >= 50:
        return "fair"
    if score >= 25:
        return "poor"
    return "critical"


def _fmt_hr(hs: int) -> str:
    """Format hashrate in H/s to human-readable string."""
    if hs >= 1e15:
        return f"{hs / 1e15:.2f} PH/s"
    if hs >= 1e12:
        return f"{hs / 1e12:.2f} TH/s"
    if hs >= 1e9:
        return f"{hs / 1e9:.2f} GH/s"
    if hs >= 1e6:
        return f"{hs / 1e6:.2f} MH/s"
    return f"{hs:.0f} H/s"


def _fmt_uptime(seconds: int) -> str:
    """Format uptime in seconds to human-readable string."""
    if not seconds:
        return "—"
    d = seconds // 86400
    h = (seconds % 86400) // 3600
    m = (seconds % 3600) // 60
    parts = []
    if d:
        parts.append(f"{d}d")
    if h:
        parts.append(f"{h}h")
    if m:
        parts.append(f"{m}m")
    return " ".join(parts) if parts else "<1m"


def parse_diff_to_float(diff_str: str) -> float:
    """Parse a difficulty string like '42.8T' to float."""
    if not diff_str:
        return 0.0
    if isinstance(diff_str, (int, float)):
        return float(diff_str)
    try:
        s = str(diff_str).strip()
        m = __import__("re").match(r"^([\d.]+)\s*([kKmMgGtTpPeE]?)", s)
        if not m:
            return 0.0
        num = float(m.group(1))
        suf = m.group(2).upper()
        mult = {"": 1, "K": 1e3, "M": 1e6, "G": 1e9, "T": 1e12, "P": 1e15, "E": 1e18}
        return num * mult.get(suf, 1)
    except (ValueError, TypeError):
        return 0.0


# ══════════════════════════════════════════════════════════════════════════
# AGENT API — /api/agent/*  (SaaS: local agent → cloud dashboard)
# ══════════════════════════════════════════════════════════════════════════
# The user runs a LIGHTWEIGHT agent on their home LAN (Docker). The agent
# connects OUT to this cloud dashboard (no open ports needed — NAT/CGNAT
# safe) and:
#   • registers devices it discovers (scan ARP/subnet local)
#   • pushes telemetry in batches (every ~30s)
#   • pulls queued commands (restart/identify) and acks the result
# Auth: `Authorization: Bearer <agent-token>` — a long-lived JWT minted via
# POST /api/agent/token by a logged-in user, scoped to their tenant.
# The agent token is a JWT with the `agent: true` claim; tenant comes from
# `sub` (same as user tokens).

agent_bp = Blueprint("agent", __name__, url_prefix="/api/agent")

# Long-lived agent token: 1 year. The agent runs unattended on the home LAN;
# a short-lived token would break polling until the user re-generates it.
AGENT_TOKEN_TTL = 365 * 86400
# Physical intent is short-lived. A command that was not delivered within
# five minutes must be re-issued by the operator after state/policy recheck.
AGENT_COMMAND_TTL_S = 5 * 60
_AGENT_COMMAND_READY_STATES = frozenset(
    {"ONLINE", "HASHING", "IDLE", "WARNING", "PAUSED"}
)


def _require_caller_identity_on_cloud(min_role: str = "member"):
    """Require an authorized human/API-key principal for cloud token admin.

    Why this exists: ``_role_required("member")`` is a **no-op** in open mode (no
    ``API_KEY``/``TENANT_API_KEYS`` configured) — the operator is implicitly the
    owner. That is correct on a self-hosted instance, where being able to reach
    the API already implies owning it, and wrong on a public one.

    Measured in production (``healthz`` → ``"cloud": true``, no auth env set):
    an **unauthenticated** ``POST /api/agent/token`` from the internet returned
    **200** with a **1-year JWT for tenant `default`** — enough to register
    devices into the operator's tenant and to pull its queued commands. The
    route's own docstring promised "a logged-in user (member+)", which open mode
    never enforced.

    Credentials accepted are exactly the ones ``_require_local_or_session``
    already trusts — a raw opaque header is never authentication:

      * a Bearer token that decodes/verifies as a real JWT, or
      * an ``X-API-Key`` that resolves to a configured tenant.

    Self-hosted instances (no cloud flag) keep open mode untouched. There is no
    localhost exemption: on a cloud host ``127.0.0.1`` is the platform's own
    infrastructure, not the operator's machine.
    """

    def decorator(f):
        @wraps(f)
        def wrapper(*args, **kwargs):
            from config import is_cloud_deploy

            if not is_cloud_deploy():
                return f(*args, **kwargs)

            from services.auth import resolve_tenant_for_api_key, verify_token
            from services.tenant import ROLE_PRIORITY

            auth = request.headers.get("Authorization", "")
            if auth.startswith("Bearer "):
                payload = verify_token(auth[7:], expected_type="access")
                if payload:
                    # Agent JWTs authenticate the unattended collector only.
                    # They must never administer credentials, even when their
                    # signature is valid or their epoch was later revoked.
                    if payload.get("agent") or payload.get("role") == "agent":
                        log.warning(
                            "[agent] agent principal refused token administration"
                        )
                        return (
                            jsonify(
                                {
                                    "error": "user identity required to manage agent tokens",
                                    "code": "AGENT_TOKEN_USER_REQUIRED",
                                }
                            ),
                            403,
                        )
                    role = str(payload.get("role") or "admin")
                    if ROLE_PRIORITY.get(role, 0) >= ROLE_PRIORITY.get(min_role, 0):
                        return f(*args, **kwargs)
                    return (
                        jsonify(
                            {
                                "error": "permission denied",
                                "required_role": min_role,
                                "role": role,
                            }
                        ),
                        403,
                    )

            api_key = request.headers.get("X-API-Key", "")
            if api_key and resolve_tenant_for_api_key(api_key) is not None:
                return f(*args, **kwargs)

            log.warning(
                "[agent] anonymous agent-token administration refused from %s",
                request.remote_addr or "?",
            )
            return (
                jsonify(
                    {
                        "error": "authentication required to manage agent tokens",
                        "code": "AGENT_TOKEN_NEEDS_IDENTITY",
                        "detail": (
                            "Esta instância roda na nuvem e não tem "
                            "API_KEY/TENANT_API_KEYS configurados, então não há como "
                            "provar quem está pedindo. Um token de agente dura 1 ano e "
                            "dá acesso à sua frota: ele exige credencial. Configure "
                            "API_KEY (ou TENANT_API_KEYS) no deploy e envie o header "
                            "X-API-Key, ou rode o dashboard localmente para usar o modo "
                            "aberto."
                        ),
                    }
                ),
                403,
            )

        return wrapper

    return decorator


def _require_agent(f):
    """Require a valid agent token (JWT with `agent: true` claim).
    Injects `agent_tenant_id` (the tenant that owns the agent) into kwargs.

    Além da assinatura, um token de agente tem de estar **vigente**: o tenant
    pode revogar TODOS os seus tokens de uma vez (`POST /api/agent/tokens/
    revoke`), o que incrementa o epoch do tenant. Um token cujo `agent_epoch`
    é anterior ao atual está morto — esta é a única via de invalidação, porque
    a blacklist de `services/auth` exige a string do token e não é durável
    para tokens de 1 ano (Issue #582).

    Este é o ÚNICO consumidor de tokens de agente: o claim `role: "agent"`
    resolve para prioridade 0 em ROLE_PRIORITY, então nenhuma rota de usuário
    aceita um token de agente.
    """

    @wraps(f)
    def wrapper(*args, **kwargs):
        from services.auth import verify_token
        from services.agent_tokens import is_revoked

        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return jsonify({"error": "agent token required"}), 401
        payload = verify_token(auth_header[7:], expected_type="access")
        if not payload or not payload.get("agent"):
            return jsonify({"error": "invalid agent token"}), 401
        if is_revoked(payload):
            return (
                jsonify(
                    {
                        "error": "agent token revoked",
                        "code": "AGENT_TOKEN_REVOKED",
                        "hint": (
                            "Este token foi revogado. Gere um novo em "
                            "POST /api/agent/token (logado) e atualize "
                            "CYPHER65_AGENT_TOKEN no agente."
                        ),
                    }
                ),
                401,
            )
        kwargs["agent_tenant_id"] = payload.get("sub") or "default"
        return f(*args, **kwargs)

    return wrapper


@agent_bp.route("/token", methods=["POST"])
@require_tenant
# Identity first: on a cloud host the refusal must name the missing credential.
@_require_caller_identity_on_cloud("member")
@_role_required("member")
def agent_issue_token(tenant_id: str = ""):
    """Mint a long-lived agent token for the caller's tenant.

    Requires a logged-in user (member+) — and, on a cloud deploy, a credential
    that actually proves one: open mode makes ``_role_required`` a no-op, so
    without ``_require_caller_identity_on_cloud`` a public instance handed a
    1-year fleet token to any anonymous POST. Returns the JWT the user pastes
    into the agent's env (CYPHER65_AGENT_TOKEN).
    """
    from services.auth import create_token
    from services.agent_tokens import EPOCH_CLAIM, get_epoch

    tid = tenant_id or "default"
    # O epoch vai NO token: é ele que permite revogar todos os tokens deste
    # tenant depois, sem rotacionar SECRET_KEY (Issue #582). `None` (leitura
    # indisponível) vira 0, que é o mesmo valor dos tokens pré-feature —
    # ambos morrem no primeiro bump, que é o comportamento fail-closed.
    epoch = get_epoch(tid) or 0
    token = create_token(
        subject=tid,
        ttl=AGENT_TOKEN_TTL,
        extra_claims={"agent": True, "role": "agent", EPOCH_CLAIM: epoch},
    )
    _log_audit(tid, "agent.token_issued", details={"ttl_days": 365, "epoch": epoch})
    return jsonify(
        {
            "success": True,
            "token": token,
            "tenant_id": tid,
            "expires_in": AGENT_TOKEN_TTL,
            "agent_epoch": epoch,
            "server_url": request.url_root.rstrip("/"),
            "usage": "CYPHER65_AGENT_TOKEN=<token> em Docker na sua LAN (o agente conecta para fora)",
        }
    )


@agent_bp.route("/tokens/revoke", methods=["POST"])
@require_tenant
# Identity first: on a cloud host the refusal must name the missing credential.
@_require_caller_identity_on_cloud("admin")
@_role_required("admin")
def agent_revoke_tokens(tenant_id: str = ""):
    """Revoga TODOS os tokens de agente do tenant do chamador (Issue #582).

    Incrementa o epoch do tenant: todo token cunhado antes deixa de valer —
    inclusive os emitidos antes desta feature existir (não têm o claim, contam
    como epoch 0). Sem rotacionar ``SECRET_KEY``, que deslogaria todos os
    usuários do dashboard.

    Identidade MAIS restrita que a cunhagem (Issue #586): `admin`, enquanto
    `POST /api/agent/token` continua `member`. A assimetria é deliberada —
    cunhar afeta quem cunha, revogar derruba a frota inteira do tenant de uma
    vez e não tem desfazer. Também exige credencial real numa instância de
    nuvem, e o escopo é estrito do tenant: ninguém revoga o de outro.

    A ordem dos decorators importa: `_role_required` fica FORA de
    `_require_caller_identity_on_cloud`, então numa instância sem
    `API_KEY`/`TENANT_API_KEYS` o RBAC é no-op (modo aberto do self-host, onde
    o operador é o dono) e a recusa de um POST anônimo vem da identidade —
    403 `AGENT_TOKEN_NEEDS_IDENTITY`, que é o que
    ``scripts/verify_production.py`` cobra em produção. Com auth configurada, o
    RBAC recusa antes e a resposta é `permission denied`.

    Um erro de persistência devolve 500 — uma revogação que não aconteceu não
    pode ser reportada como sucesso.
    """
    from services.agent_tokens import bump_epoch, get_epoch

    tid = tenant_id or "default"
    try:
        previous = get_epoch(tid) or 0
        epoch = bump_epoch(tid)
    except Exception as e:  # noqa: BLE001 — reporta, nunca mente
        log.error("[agent] revogação de tokens falhou (%s): %s", tid, e)
        return (
            jsonify(
                {
                    "success": False,
                    "error": "não consegui registrar a revogação",
                    "detail": str(e)[:200],
                }
            ),
            500,
        )
    _log_audit(
        tid,
        "agent.tokens_revoked",
        details={"from_epoch": previous, "to_epoch": epoch},
    )
    return jsonify(
        {
            "success": True,
            "tenant_id": tid,
            "revoked_epoch": previous,
            "active_epoch": epoch,
            "agents_affected": "todos os tokens deste tenant",
            "note": (
                "Gere um token novo em POST /api/agent/token e atualize "
                "CYPHER65_AGENT_TOKEN no agente (Docker) para reconectar."
            ),
        }
    )


_agent_heartbeats = {}
_agent_heartbeats_lock = threading.Lock()
_agent_liveness = {}
_AGENT_HEARTBEAT_TTL_S = 90


def _store_agent_heartbeat(tenant_id: str, payload: dict, now=None) -> dict:
    """Refresh presence without replaying a completed scan (Issue #669).

    An empty payload is presence only. Legacy scan payloads remain supported;
    scan_received_at is server receipt time, not a claimed device observation.
    """
    now = int(now or time.time())
    key = tenant_id or "default"
    if not payload:
        with _agent_heartbeats_lock:
            previous = _agent_heartbeats.get(key) or {}
            previous_seen = int(previous.get("seen_at") or 0)
            was_alive = (
                previous_seen > 0 and now - previous_seen <= _AGENT_HEARTBEAT_TTL_S
            )
            clean = dict(previous)
            clean["seen_at"] = now
            _agent_heartbeats[key] = clean
            _agent_liveness[key] = True
        if not was_alive:
            emit_event("fleet.agent.connected", tenant_id=key, source="heartbeat")
        return clean
    allowed = {
        "result",
        "host_count",
        "found",
        "truncated",
        "subnet_count",
        "prefix_lens",
        "explicit",
    }
    clean = {k: payload.get(k) for k in allowed}
    prefixes = clean.get("prefix_lens") or []
    if not isinstance(prefixes, list):
        prefixes = []
    clean["prefix_lens"] = [
        int(p) for p in prefixes if str(p).isdigit() or isinstance(p, int)
    ][:8]
    for key in ("host_count", "found", "subnet_count"):
        try:
            clean[key] = max(0, int(clean.get(key) or 0))
        except (TypeError, ValueError):
            clean[key] = 0
    result = str(clean.get("result") or "unknown")[:32]
    if result not in ("ok", "no_devices", "no_lan"):
        result = "unknown"
    clean["result"] = result
    clean["truncated"] = bool(clean.get("truncated"))
    clean["explicit"] = bool(clean.get("explicit"))
    clean["seen_at"] = now
    clean["scan_received_at"] = now
    key = tenant_id or "default"
    with _agent_heartbeats_lock:
        previous = _agent_heartbeats.get(key) or {}
        previous_seen = int(previous.get("seen_at") or 0)
        was_alive = previous_seen > 0 and now - previous_seen <= _AGENT_HEARTBEAT_TTL_S
        _agent_heartbeats[key] = clean
        _agent_liveness[key] = True
    if not was_alive:
        emit_event("fleet.agent.connected", tenant_id=key, source="heartbeat")
    return clean


def agent_presence(tenant_id: str, now=None) -> dict:
    """Alive vs no-telemetry: a heartbeat proves the agent is running even
    when zero miners answered."""
    now = int(now or time.time())
    key = tenant_id or "default"
    event_name = None
    with _agent_heartbeats_lock:
        row = dict(_agent_heartbeats.get(key) or {})
        if not row:
            return {"alive": False, "last_seen": None, "scan": None}
        last = int(row.get("seen_at") or 0)
        alive = last > 0 and (now - last) <= _AGENT_HEARTBEAT_TTL_S
        was_alive = _agent_liveness.get(key)
        if was_alive is None:
            _agent_liveness[key] = alive
        elif was_alive != alive:
            _agent_liveness[key] = alive
            event_name = (
                "fleet.agent.connected" if alive else "fleet.agent.disconnected"
            )
    if event_name:
        emit_event(event_name, tenant_id=key, last_seen=last)
    scan = {
        "result": row.get("result"),
        "host_count": row.get("host_count"),
        "found": row.get("found"),
        "truncated": row.get("truncated"),
        "subnet_count": row.get("subnet_count"),
        "prefix_lens": row.get("prefix_lens") or [],
        "explicit": row.get("explicit"),
        "received_at": row.get("scan_received_at"),
    }
    if "result" not in row:
        scan = None
    return {"alive": alive, "last_seen": last or None, "scan": scan}


@agent_bp.route("/heartbeat", methods=["POST"])
@_require_agent
def agent_heartbeat(agent_tenant_id: str = ""):
    """Agent-alive diagnostic with no device IPs (Issue #638)."""
    raw_body = request.get_data(cache=True)
    data = request.get_json(silent=True) if raw_body else {}
    if not isinstance(data, dict):
        return jsonify({"error": "invalid_payload"}), 400
    _store_agent_heartbeat(agent_tenant_id, data)
    return jsonify({"success": True, "agent": agent_presence(agent_tenant_id)})


@agent_bp.route("/register", methods=["POST"])
@_require_agent
def agent_register_devices(agent_tenant_id: str = ""):
    """Register devices by valid tenant-scoped MAC; IP is their locator.
    Body: {"devices": [{"ip": ..., "name": ..., "model": ...,
           "firmware": ..., "version": ..., "hostname": ...,
           "type": "bitaxe"|"cgminer", "mac": ...}, ...]}
    Returns the registered device dicts."""
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"error": "object payload required"}), 400
    devices = data.get("devices") or []
    if not isinstance(devices, list) or not devices:
        return jsonify({"error": "devices array required"}), 400
    out = []
    blocked = []
    for d in devices:
        if not isinstance(d, dict) or not isinstance(d.get("ip"), str):
            blocked.append(
                {"error": "device object with ip required", "code": "INVALID_DEVICE"}
            )
            continue
        ip = d["ip"].strip()
        if not ip:
            blocked.append({"error": "ip required", "code": "INVALID_DEVICE"})
            continue
        try:
            existing = _registry.find_device_for_identity(
                ip, d.get("mac"), agent_tenant_id
            )
        except DeviceIdentityConflict as exc:
            blocked.append({"ip": ip, "error": str(exc), "code": exc.code})
            _log_audit(
                agent_tenant_id,
                "agent.register_blocked",
                target=ip,
                details={"reason": exc.code},
            )
            continue
        if not existing and not _can_add_worker(agent_tenant_id):
            plan = _get_tenant_plan(agent_tenant_id)
            blocked.append(
                {
                    "ip": ip,
                    "error": "plan worker limit reached",
                    "max_workers": plan["max_workers"],
                    "plan": plan["plan"],
                }
            )
            _log_audit(
                agent_tenant_id,
                "agent.register_blocked",
                target=ip,
                details={"reason": "plan_worker_limit"},
            )
            continue
        try:
            dev = _registry.upsert_agent_device(
                ip,
                name=(d.get("name") or "").strip(),
                tenant_id=agent_tenant_id,
                info={
                    "model": d.get("model"),
                    "firmware": d.get("firmware"),
                    "version": d.get("version"),
                    "hostname": d.get("hostname"),
                    "mac": d.get("mac"),
                    "manufacturer": d.get("manufacturer"),
                    # type drives capabilities (bitaxe restart/identify via :80;
                    # cgminer restart via :4028, no identify).
                    "type": d.get("type"),
                },
            )
        except DeviceIdentityConflict as exc:
            blocked.append({"ip": ip, "error": str(exc), "code": exc.code})
            _log_audit(
                agent_tenant_id,
                "agent.register_blocked",
                target=ip,
                details={"reason": exc.code},
            )
            continue
        if not dev:
            # Tombstone: operator removed this IP — the agent must NOT
            # resurrect it. Report it as blocked so the agent drops it from
            # its poll set instead of 403-spamming telemetry forever.
            blocked.append({"ip": ip, "error": "device removed by operator"})
            _log_audit(
                agent_tenant_id,
                "agent.register_blocked",
                target=ip,
                details={"reason": "device_removed"},
            )
            continue
        out.append(dev)
    _log_audit(
        agent_tenant_id,
        "agent.register",
        details={"count": len(out), "blocked": len(blocked)},
    )
    return (
        jsonify(
            {
                "success": True,
                "registered": out,
                "count": len(out),
                "blocked": blocked,
                "blocked_count": len(blocked),
            }
        ),
        201,
    )


def _agent_identity_error(exc, tenant_id):
    _log_audit(tenant_id, "agent.telemetry_blocked", details={"reason": exc.code})
    removed = isinstance(exc, DeviceRemoved)
    return jsonify(
        {"success": False, "code": exc.code, "error": str(exc), "removed": removed}
    ), (410 if removed else 409)


@agent_bp.route("/telemetry", methods=["POST"])
@_require_agent
def agent_telemetry(agent_tenant_id: str = ""):
    """Push telemetry for one device (agent polling result).
    Body: {"ip": ..., "mac": ..., "telemetry": {...}} — telemetry uses the SAME
    normalized shape as the registry's extract_telemetry (hashrate_hs,
    temperature, fan_rpm, power_watts, best_diff, shares_*, ...)."""
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict) or not isinstance(data.get("ip"), str):
        return jsonify({"error": "object with ip required"}), 400
    ip = data["ip"].strip()
    tel = data.get("telemetry")
    idempotency_key = data.get("idempotency_key", "")
    # Require the explicit key: `telemetry: {}` (empty) is legal (a device
    # that answered nothing), but a MISSING key is a malformed push.
    if not ip or not isinstance(tel, dict):
        return jsonify({"error": "ip and telemetry object required"}), 400
    if idempotency_key and (
        not isinstance(idempotency_key, str)
        or not re.fullmatch(r"[A-Za-z0-9._:-]{8,128}", idempotency_key)
        or not isinstance(tel.get("ts"), int)
        or isinstance(tel.get("ts"), bool)
        or tel.get("ts", 0) <= 0
    ):
        return (
            jsonify({"error": "invalid idempotency_key or missing sample timestamp"}),
            400,
        )
    identity_mac = data.get("mac")
    try:
        device = _registry.find_device_for_identity(ip, identity_mac, agent_tenant_id)
        if not device or device["ip_address"] != ip:
            raise DeviceIdentityConflict(
                "register the identity and current IP locator before telemetry"
            )
        if "device_id" in data and data["device_id"] != device["id"]:
            raise DeviceIdentityConflict("device_id contradicts registered identity")
        if "device_id" in tel and tel["device_id"] != device["id"]:
            raise DeviceIdentityConflict(
                "sample device_id contradicts registered identity"
            )
        if "mac" in tel and normalize_device_mac(tel["mac"]) != normalize_device_mac(
            identity_mac
        ):
            raise DeviceIdentityConflict("sample MAC contradicts envelope identity")
    except DeviceIdentityConflict as exc:
        return _agent_identity_error(exc, agent_tenant_id)
    errors = validate_agent_telemetry(tel)
    if errors:
        reasons = sorted({error["reason"] for error in errors})
        fields = sorted({error["field"] for error in errors})
        is_new_quarantine = False
        if device:
            try:
                is_new_quarantine = _registry.record_telemetry_quarantine(
                    device["id"],
                    fields,
                    reasons,
                    tenant_id=agent_tenant_id,
                    identity_mac=identity_mac,
                    expected_ip=ip,
                )
            except DeviceIdentityConflict as exc:
                return _agent_identity_error(exc, agent_tenant_id)
        if is_new_quarantine:
            log.warning(
                "[agent.telemetry_quarantined] tenant=%s ip=%s fields=%s reasons=%s",
                agent_tenant_id,
                ip,
                fields,
                reasons,
            )
            _log_audit(
                agent_tenant_id,
                "agent.telemetry_quarantined",
                target=ip,
                details={"fields": fields, "reasons": reasons},
            )
        return (
            jsonify(
                {
                    "success": False,
                    "error": "telemetry rejected",
                    "code": "INVALID_TELEMETRY",
                    "reason": ",".join(reasons),
                    "fields": fields,
                    "quarantined": bool(device),
                }
            ),
            422,
        )
    # Echo the PERSISTED status (the registry decides ONLINE/IDLE/PAUSED/
    # STALE/OFFLINE honestly — an empty heartbeat is presence, not health;
    # re-deriving from the raw payload here would fake an IDLE for a miner
    # that answered nothing). Fleet audit, Issue #627.
    try:
        status = _registry.save_agent_telemetry(
            device["id"],
            tel,
            tenant_id=agent_tenant_id,
            idempotency_key=idempotency_key,
            identity_mac=identity_mac,
            expected_ip=ip,
        )
    except DeviceIdentityConflict as exc:
        return _agent_identity_error(exc, agent_tenant_id)
    except TelemetryIdempotencyConflict:
        return (
            jsonify({"success": False, "error": "idempotency key payload conflict"}),
            409,
        )
    return jsonify(
        {
            "success": True,
            "device_id": device["id"],
            "status": status,
        }
    )


def _valid_agent_probe_target(target) -> bool:
    """Allow one literal RFC1918/CGNAT IPv4 target for read-only probing."""
    if not isinstance(target, str) or not target or target != target.strip():
        return False
    try:
        address = ipaddress.ip_address(target)
    except ValueError:
        return False
    allowed_networks = (
        ipaddress.ip_network("10.0.0.0/8"),
        ipaddress.ip_network("172.16.0.0/12"),
        ipaddress.ip_network("192.168.0.0/16"),
        ipaddress.ip_network("100.64.0.0/10"),
    )
    return (
        address.version == 4
        and any(address in network for network in allowed_networks)
        and not (address.is_loopback or address.is_link_local)
    )


@agent_bp.route("/commands/pull", methods=["POST"])
@_require_agent
def agent_pull_commands(agent_tenant_id: str = ""):
    """Pull queued commands (restart/identify) for this tenant's devices.
    Returns [] when nothing is pending."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "object payload required"}), 400
    protocol = data.get("command_protocol")
    identity_capable = type(protocol) is int and protocol == 1
    cmds = _registry.pending_agent_commands(tenant_id=agent_tenant_id)
    pulled = []
    now = int(time.time())
    from services.safety_policy import can_execute_physical_command

    for c in cmds:
        dev = _registry.get_device(c["device_id"], tenant_id=agent_tenant_id)
        command = str(c.get("command") or "")
        reason = ""
        terminal_status = "blocked"
        try:
            age = now - int(c.get("created_at") or 0)
        except (TypeError, ValueError, OverflowError):
            age = AGENT_COMMAND_TTL_S + 1
        if c.get("status") == "pulled" and command != "probe":
            # Delivery may have happened before a process/ACK failure. Never
            # confuse absent acknowledgement with permission to repeat an effect.
            reason = "delivery_outcome_unknown"
            terminal_status = "unknown"
        elif age < 0 or age > AGENT_COMMAND_TTL_S:
            reason = "command_expired"
            terminal_status = "expired"
        elif command == "probe":
            params = c.get("params")
            target = params.get("ip") if isinstance(params, dict) else None
            if not _valid_agent_probe_target(target):
                reason = "probe_target_invalid"
            elif _registry.mark_command_pulled(
                c["id"],
                tenant_id=agent_tenant_id,
                max_age=AGENT_COMMAND_TTL_S,
            ):
                # Discovery is read-only and explicitly requested by an
                # authenticated tenant. It does not inherit physical command
                # gates, but it remains private-address, tenant and TTL scoped.
                pulled.append(
                    {
                        "id": c["id"],
                        "device_id": "_probe",
                        "ip_address": target,
                        "command": "probe",
                        "params": {"ip": target},
                    }
                )
                continue
            else:
                # Another concurrent pull claimed a valid probe first.
                continue
        elif not can_execute_physical_command():
            reason = "deployment_policy_disabled"
        elif not identity_capable:
            # Old agents ignore new envelope fields. Leave pending until an
            # upgraded consumer arrives or the operator's intent expires.
            continue
        elif not dev:
            reason = "device_missing"
        elif not int(dev.get("agent_managed", 0) or 0):
            reason = "device_not_agent_managed"
        elif (
            str(dev.get("status") or "OFFLINE").upper()
            not in _AGENT_COMMAND_READY_STATES
        ):
            reason = "device_not_ready"
        elif not dev.get("ip_address"):
            reason = "device_ip_missing"
        elif command not in _caps_supported_commands(dev.get("capabilities")):
            reason = "command_capability_missing"
        elif not normalize_device_mac(dev.get("mac_address")) or (
            not isinstance(dev.get("capabilities"), dict)
            or dev["capabilities"].get("agent_protocol")
            not in {"bitaxe", "cgminer", "braiins"}
        ):
            reason = "command_identity_unavailable"

        if reason:
            _registry.terminalize_agent_command(
                c["id"], agent_tenant_id, terminal_status, reason
            )
            _log_audit(
                agent_tenant_id,
                "fleet.agent_command_blocked",
                target=c.get("device_id") or "",
                details={
                    "command": command,
                    "command_id": c.get("id"),
                    "reason": reason,
                    "terminal_status": terminal_status,
                },
            )
            continue

        if _registry.mark_command_pulled(
            c["id"],
            tenant_id=agent_tenant_id,
            max_age=AGENT_COMMAND_TTL_S,
        ):
            # The agent executes commands on the HOME network and needs the
            # LAN IP, not the registry UUID.
            pulled.append(
                {
                    "id": c["id"],
                    "device_id": c["device_id"],
                    "ip_address": (dev or {}).get("ip_address", ""),
                    "command": c["command"],
                    "params": c.get("params", {}),
                    "command_protocol": 1,
                    "expires_at": int(c["created_at"]) + AGENT_COMMAND_TTL_S,
                    "expected_mac": normalize_device_mac(dev.get("mac_address")),
                    "expected_type": dev["capabilities"]["agent_protocol"],
                }
            )
    return jsonify({"success": True, "commands": pulled})


@agent_bp.route("/commands/<command_id>/ack", methods=["POST"])
@_require_agent
def agent_ack_command(command_id: str, agent_tenant_id: str = ""):
    """Ack a command result after executing it locally.
    Body: {"success": bool, "result": str|dict}"""
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or type(data.get("success")) is not bool:
        return jsonify({"error": "success must be a boolean"}), 400
    success = data["success"]
    result = data.get("result") or ""
    if isinstance(result, (dict, list)):
        result = json.dumps(result)
    ok = _registry.ack_agent_command(
        command_id, agent_tenant_id, success=success, result=str(result)
    )
    return (
        jsonify({"success": ok})
        if ok
        else (jsonify({"error": "command not found"}), 404)
    )


# ── Agent assets: the 1-line installer + the stdlib-only agent.py ─────────
# The user's dashboard shows `curl -sSL <origin>/agent/install.sh | bash`.
# The installer downloads agent.py from here — both served from the repo's
# agent/ directory, public (no auth: they are scripts the user must be able
# to fetch from a machine OUTSIDE the dashboard session).

agent_assets_bp = Blueprint("agent_assets", __name__, url_prefix="/agent")

_AGENT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "agent")


@agent_assets_bp.route("/install.sh", methods=["GET"])
def agent_install_script():
    """Serve the one-line installer (bash). Public — the whole point is a
    curl|bash from a machine on the user's LAN."""
    path = os.path.join(_AGENT_DIR, "install.sh")
    if not os.path.exists(path):
        return jsonify({"error": "installer not found"}), 404
    return send_file(path, mimetype="text/x-shellscript", max_age=300, conditional=True)


@agent_assets_bp.route("/agent.py", methods=["GET"])
def agent_script():
    """Serve the stdlib-only agent source the installer downloads. Public."""
    path = os.path.join(_AGENT_DIR, "agent.py")
    if not os.path.exists(path):
        return jsonify({"error": "agent script not found"}), 404
    return send_file(path, mimetype="text/x-python", max_age=300, conditional=True)
