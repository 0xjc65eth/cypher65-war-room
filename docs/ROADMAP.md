# docs/ROADMAP.md — V2 evolution roadmap

**Date**: 2026-12-07 · **Base**: `claude/v2-upgrade` · **Vision**: docs/VISION.md

**Classes**:
- 🟢 GREEN: execute directly.
- 🟡 YELLOW: execute with the advisor and tests before and after.
- 🔴 RED: payments, webhooks, licences, JWT, tenants, hardware, schema, or a module redesign. These go on their own branch `claude/red-<name>` cut from `claude/v2-upgrade`, and are **never merged** without human review.

**Subagent model** (annotation only; this cycle runs inline, with no agents spawned):
- *haiku*: mechanical work (docs, lint, size checks).
- *sonnet*: ordinary features and tests.
- *opus*: security, architecture, RED.

**Priority** = impact × (1/risk) × (1/effort). P1 tasks run in this cycle.

## Epic E1 — Observability & reliability

| ID | Task | Class | Model | Pri | Acceptance criteria | Status |
|----|------|-------|-------|-----|---------------------|--------|
| E1.1 | Fix CSP so frontend Sentry works when `SENTRY_DSN` is set | 🟡 | opus | P1 | With DSN: `script-src` contains `https://browser.sentry-cdn.com` and `connect-src` contains the DSN's own `scheme://host`, derived with `urlparse`. Without DSN: CSP is byte-identical to before. Malformed DSN: no extra origin. Tests added | ✅ `75df118` |
| E1.2 | `/healthz` states staleness | 🟢 | sonnet | P1 | Still HTTP 200 (no Render restart loop). New fields: `stale` (bool), `stale_after_s` (from `POLL_INTERVAL`), `status` ∈ {`ok`,`stale`,`no_data`}. Before the first poll: `no_data`, never a fake age | ✅ `2d966bd` |
| E1.3 | Prometheus/OpenMetrics text endpoint | 🟡 | opus | P1 | `GET /api/admin/metrics` behind the existing admin gate, stdlib only (no new dependency), `text/plain; version=0.0.4`. Exposes snapshot age, stale flag and error/degradation counts. Absent data is **omitted**, never zero-filled. Tests check the gate and the format | ✅ `d99f256` |
| E1.4 | ntfy notification channel (opt-in) | 🟡 | sonnet | P3 | Env-gated, off by default, egress allowlisted, tests with a mock HTTP server | backlog |
| E1.6 | Alert when telemetry goes stale (uses the E1.2 verdict) through the existing alert engine | 🟡 | sonnet | P2 | Raised once per stale episode and cleared on recovery. Never fires before the first poll (`no_data`). Tests | backlog |
| E1.5 | Distributed rate limit (Redis) | 🔴 | opus | — | **Deferred.** Trigger: >1 HTTP worker in any deploy. See VISION §6 | deferred |

## Epic E2 — Security hardening

| ID | Task | Class | Model | Pri | Acceptance criteria | Status |
|----|------|-------|-------|-----|---------------------|--------|
| E2.1 | Remove the dead `settings_json\|safe` sink in `dashboard.html` | 🟢 | haiku | P1 | No `\|safe` inside `<script>` in templates. Test asserts it. JS still reads `SETTINGS_CACHE` from its own module | ✅ `7f1fe5f` |
| E2.2 | HSTS on HTTPS responses + `Permissions-Policy` | 🟡 | sonnet | P1 | `Strict-Transport-Security` only when the request is HTTPS (`request.is_secure` or a trusted proxy), so the plain-HTTP LAN self-host is unaffected. `Permissions-Policy` denies camera, mic and geolocation. Tests | ✅ `de0f47f` |
| E2.3 | SRI on pinned CDN scripts | 🟡 | sonnet | P2 | `integrity=` computed from the **real** file bytes, never invented, with a test that recomputes it. If the bytes can't be obtained, defer and record why | ✅ Chart.js `c2eccf9`; Sentry deferred (no 2nd source) |
| E2.4 | CSP nonce for inline scripts, neutralizing `script-src 'unsafe-inline'` for CSP2+ browsers | 🔴 | opus | P1 | Branch `claude/red-csp-nonce`. Per-request nonce in script-src only, minted lazily via a context processor, on the 2 existing inline scripts (boot globals and Sentry init; the JSON-block idea was dropped per A3). 11 template + 2 JS-built `onclick` converted to delegated listeners. `'unsafe-inline'` kept as the CSP1 fallback (neutralized for CSP2+). `style-src 'unsafe-inline'` kept. Playwright clicks every converted control with 0 violations, and a negative control proves a non-nonced script is blocked | 🔴 implemented on `claude/red-csp-nonce` @ `838991f`, **not merged**, awaiting human review |
| E2.6 | Access audit | 🟢 | sonnet | P2 | **Already exists for auth**: login, failed login and logout write `audit_logs` (`routes/auth_routes.py`). Gap to check: are `/api/admin/*` reads audit-logged? Add a test plus logging if not | backlog |
| E2.5 | Raise the CI coverage floor to 86% | 🟡 | haiku | P2 | `ci.yml` `--cov-fail-under=86` | backlog (CI change needs human review) |

## Epic E3 — Performance

| ID | Task | Class | Model | Pri | Acceptance criteria | Status |
|----|------|-------|-------|-----|---------------------|--------|
| E3.1 | Reproducible in-process perf baseline | 🟢 | haiku | P1 | `scripts/perf_baseline.py` prints p50/p95 per hot route plus asset raw/gzip bytes, and is recorded before and after in V2_REPORT | ✅ `eac6a4e` |
| E3.3 | Shrink the dashboard HTML (259 KB uncompressed at baseline) and `app.js` (864 KB raw / 236 KB gzip), e.g. by lazy-loading rarely used panels | 🟡 | opus | P3 | Measured drop in `scripts/perf_baseline.py`. E2E green | backlog |
| E3.4 | Fix `scripts/bench_api.py`, which benchmarks `/api/snapshot`, a route that doesn't exist | 🟢 | haiku | P2 | Uses only existing routes | backlog |
| E3.2 | Budget check for `app.js` size in CI | 🟢 | haiku | P3 | Fails when gzip grows more than 5% against a committed budget | backlog |

## Epic E4 — UX (dashboard + mobile)

| ID | Task | Class | Model | Pri | Acceptance criteria | Status |
|----|------|-------|-------|-----|---------------------|--------|
| E4.1 | Global "data freshness" indicator driven by the new `/healthz` status | 🟡 | sonnet | P2 | Badge shows `stale` / `no data` from the server verdict. Playwright screenshot. Never shows a number when `no_data` | backlog |
| E4.2 | Mobile: surface the same freshness verdict | 🟡 | sonnet | P3 | Jest test + typed API client | backlog |
| E4.3 | Umbrel/Start9 packaging | 🟡 | sonnet | P3 | Manifest + docs; no secrets baked in | backlog |

## Epic E5 — Data quality (honest telemetry)

| ID | Task | Class | Model | Pri | Acceptance criteria | Status |
|----|------|-------|-------|-----|---------------------|--------|
| E5.1 | Contract test: every `/api/v1/status` integration has `status` ∈ {online, stale, offline} and no value when offline | 🟢 | sonnet | P2 | Test added | backlog |

## Epic E6 — Safe fleet automation

| ID | Task | Class | Model | Pri | Acceptance criteria | Status |
|----|------|-------|-------|-----|---------------------|--------|
| E6.1 | Batch dry-run plan (N devices → one preview, per-device confirmation) | 🔴 | opus | P3 | Own branch. dry_run default. One confirmation token per device. Audit per device. No real device calls in tests | backlog |

## Epic E7 — Tests & CI

| ID | Task | Class | Model | Pri | Acceptance criteria | Status |
|----|------|-------|-------|-----|---------------------|--------|
| E7.1 | Document that local-port tests need `allowLocalBinding` in sandboxed agents | 🟢 | haiku | P2 | Note in TEST_STRATEGY.md | backlog |

## Execution order this cycle

E3.1 → E1.1 → E2.1 → E1.2 → E2.2 → E1.3 → (E2.3 if real bytes are available) → E2.4 (RED branch).

## Rollback

- Each task is one commit on `claude/v2-upgrade`, so `git revert <sha>` undoes it.
- RED work lives only on its own branch; deleting the branch is the rollback.
