# docs/VISION.md — CYPHER65 War Room, product vision (V2)

**Date**: 2026-12-07 · **Branch**: `claude/v2-upgrade` · **Advisor of record**: Opus 5.5 (see PROGRESS.md A1)

## 1. Value proposition

A **self-hostable, honest** operations room for Bitcoin miners, from solo home miners with Bitaxe/NerdQaxe hardware up to small mixed fleets and hashrate renters. It shows only measured data. When a source fails, the dashboard says so (stale/offline badge) and never fills the gap with an invented number. Every action that touches hardware or money is **fail-closed**: dry-run by default, a one-time human confirmation, and an audit trail.

Verified in code:
- 3-layer device command gate: `services/command_gate.py`, `services/command_confirmation.py`, `services/safety_policy.py`.
- Stale-while-revalidate status per integration: `/api/v1/status` in `app.py`.
- Tenant isolation and audit logs: `services/tenant.py`, `@require_tenant`.

## 2. Users (ICPs, see docs/ICPS.md)

| User | What they need | Where the product serves them today |
|------|----------------|-------------------------------------|
| Solo / home miner (1–20 small devices) | One screen with hashrate, temps, best diff, pool status, and honest block-probability context | Dashboard, Block Probability Lab, Mini War Room, thermal timeline |
| Small fleet operator (20–500 devices, mixed firmware) | Fleet health, alerts, safe batch operations, energy context | `axe_fleet/`, alerts/automation engines, energy advisor, local agent |
| Hashrate renter (MRR / Braiins market) | Rental evidence, P/L as measured history, concentration risk | `services/rental_performance.py`, `hashrate_market.py` |
| Multi-tenant host (cloud deploy) | Isolation, per-tenant limits, auditability | JWT + `require_tenant`, per-tenant rate-limit keys |

## 3. Possible differentiators (3–5)

1. **Honest telemetry as a contract.** Freshness and provenance are part of every number, and the product refuses to fabricate. Most dashboards show "last value" silently.
2. **Fail-closed automation.** Commands stay dry-run until an operator confirms them with a single-use token. Real-money and physical actions are separately env-gated.
3. **Self-host at $0.** It runs as a single Python process with SQLite. No vendor cloud is required, and the operator keeps the data.
4. **Small-device first.** AxeOS/Bitaxe-class hardware gets first-class treatment, with no separate enterprise tooling required.
5. **Rental evidence.** Measured history for hashrate rentals, labelled as history and scenarios, never as forecasts.

## 4. Gaps vs. competing tools (sourced, vendor-reported unless noted)

| Tool | What it offers that we don't (yet) | Source |
|------|-----------------------------------|--------|
| Foreman (OBM) | Energy price response, time-of-use scheduling, demand-response integration; asset inventory (ASICs/PSUs/cables); fleet firmware management; SOC 2 / ISO 27001 claims | [obm.io features](https://obm.io/?p=203), [Hashrate Index review](https://hashrateindex.com/blog/top-bitcoin-mining-fleet-management-software-for-2026/), [GlobeNewswire](https://www.globenewswire.com/news-release/2026/06/24/3316876/0/en/OBM-Launches-Foreman-Intelligence-to-Deliver-Fleet-Wide-Analytics-and-AI-Powered-Insights-for-Bitcoin-Mining-Operations.html) |
| Braiins Manager | Multi-site sitemap view; batch operations; local agent → backend topology; hosting energy reports | [braiins.com/manager/features](https://braiins.com/manager/features), [academy dashboard](https://academy.braiins.com/braiins-manager/dashboard) |
| OpenAxe / MinerSentinel (open source, small devices) | Ntfy/Nostr notification channels (OpenAxe); Umbrel one-click install (MinerSentinel) | github.com/cfultz/openaxe (*seen only via mirrors in search results; origin repo unverified*), [Umbrel app store](https://apps.umbrel.com/app/miner-sentinel) |
| Awesome Miner / Hive OS / minerstat | Broad multi-vendor ASIC/GPU support, profit switching | Listicles only, **unverified**, e.g. [Hashrate Index guide](https://blog.hashrateindex.com/asic-miner-management-guide/) |

Gaps that matter for our ICPs and are realistic at $0:
- **(a)** Standard metrics export (Prometheus/OpenMetrics) so operators can use their own Grafana.
- **(b)** Push notification channels beyond Web Push, such as ntfy.
- **(c)** Batch operations that keep the dry-run plus confirmation contract.
- **(d)** Packaging for home-server app stores (Umbrel/Start9).

We deliberately do **not** chase profit switching. It conflicts with the no-profit-promise principle.

## 5. Objective "state of the art" criteria

Every criterion is measurable and is checked by a test, a script, or CI.

| Area | Criterion | How measured |
|------|-----------|--------------|
| Performance | `GET /api/healthz` p95 < 5 ms; `GET /` p95 < 50 ms; `app.js` gzip size does not grow by more than 5% per release without justification | `scripts/perf_baseline.py` (in-process) |
| Reliability | Health endpoint states staleness explicitly (`stale`, `age_s`, threshold); 0 unhandled exceptions in the suite | `tests/`, `/api/healthz` contract tests |
| Security | CSP without `script-src 'unsafe-inline'` (RED branch); HSTS on HTTPS; SRI on pinned CDN scripts; 0 HIGH findings from bandit, pip-audit and npm audit | CI gates in `.github/workflows/ci.yml` |
| Observability | Prometheus-text metrics endpoint covering data freshness and error/degradation counts (request counting is not implemented yet); frontend error capture actually works under the CSP | contract tests |
| Data quality | Every surfaced external value has a freshness flag; no hardcoded numbers in API response paths | honest-telemetry checklist, tests |
| Safe automation | 100% of hardware/money mutations pass `command_gate` with dry-run default | existing tests in `tests/` |
| Testability | Coverage ≥ 86%; pytest + JS + flake8 green; E2E green on the dashboard spec | CI |

## 6. Previously deferred items, re-evaluated

- **CSP with nonce.** The grep found only 11 template `onclick` handlers plus 2 JS-built `onclick="event.stopPropagation()"`, and no `eval`, `javascript:` URLs, or string `setTimeout`. That makes it **feasible**, so it moves to RED branch `claude/red-csp-nonce`. `style-src 'unsafe-inline'` stays (170 inline `style=` attributes).
- **Redis rate limiter.** **Still deferred.** Production runs one HTTP process (`python app.py`, see `render.yaml`). Buckets are already persisted to SQLite for restart survival, and `/healthz` advertises `rate_limit_scope: process`. Redis would add infrastructure against the $0 rule. **Trigger to revisit**: any deploy that runs gunicorn (or similar) with more than one HTTP worker. The separate `services.workers` process doesn't serve HTTP, so it doesn't count.

## 7. Biggest risks

1. Silent observability gaps, for example the frontend Sentry being blocked by our own CSP (found and being fixed in V2).
2. Ephemeral storage on free hosting (mitigated by encrypted remote backup, but still single-writer SQLite).
3. Real-hardware and real-payment paths are tested only with mocks. They need human validation.
4. `app.py` is 8.8k lines. Extract incrementally and never rewrite.
