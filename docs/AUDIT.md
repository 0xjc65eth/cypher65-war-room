# docs/AUDIT.md — Security & Architecture Audit

**Date**: 2026-12-07
**Auditor**: Claude Opus 4.6 (autonomous cycle)
**Branch**: `claude/auto-improve` (from master)
**Advisor**: Not available (`/advisor` command does not exist in this environment)

## Baseline

| Suite | Result | Coverage |
|-------|--------|----------|
| Python pytest | 5246 passed, 4 skipped | 86.39% (floor: 80%) |
| JS core | 1834 passed | — |
| Flake8 | Clean (0 errors) | — |
| E2E Playwright | Not run (requires server) | — |

## Real Architecture

```
app.py (8800+ lines)       Flask monolith — REST API, SSE, background poll workers
├─ config.py               Env-var config loader (no secrets in code)
├─ core/                   Device models, registry, alert/automation engines, safety engine
│  ├─ registry/            CoreDeviceRegistry (read-only legacy) + detector
│  ├─ alerts/              AlertEngine + AutomationEngine
│  ├─ safety/              SafetyEngine (temp/hashrate/reject limits, risk levels)
│  ├─ adapters/            Bitaxe, Braiins, CGMiner adapters
│  └─ models/              Device, Capability, DeviceStatus
├─ services/               Business logic layer (~70 modules)
│  ├─ auth.py              JWT (PyJWT HS256), blacklist, decorators
│  ├─ tenant.py            Multi-tenant isolation, RBAC, audit log
│  ├─ payments.py          Lemon Squeezy (DISABLED — no delivery channel)
│  ├─ btcpay.py            BTCPay Server (OFF by default, reconciliation gate)
│  ├─ licensing.py         PRO/PREMIUM license issuance
│  ├─ safety_policy.py     Fail-closed env-var gates for physical/payment/autonomous ops
│  ├─ command_gate.py      Unified dispatch authorization (confirmation + staleness + audit)
│  ├─ command_confirmation.py  One-time SHA-256 confirmation tokens (SQLite-persisted)
│  ├─ bootstrap.py         DB schema init, WAL, migrations
│  ├─ user_polling.py      Per-user background poll workers
│  ├─ hashrate_market.py   Braiins/NiceHash/MRR offer aggregation
│  ├─ rental_performance.py  Rental P/L, arbitrage, concentration risk
│  ├─ probability_engine.py  Block probability (geometric/Poisson model)
│  ├─ snapshot_assembly.py  Per-tenant snapshot builder
│  ├─ ai_operator.py       Natural-language assistant (DeepSeek/OpenAI)
│  ├─ pool_intelligence/   Pool selection, dry-run, rollback, Stratum v1/v2
│  └─ ... (lan_scanner, remote_backup, push_notifier, etc.)
├─ routes/                 API blueprints (13 modules)
│  ├─ auth_routes.py       Login, register, refresh, logout (rate-limited 10/min)
│  ├─ device_control.py    POST /api/devices/<id>/command (require_tenant + safety)
│  ├─ alerts_routes.py     Alert CRUD (require_tenant)
│  ├─ settings_routes.py   User settings (require_tenant)
│  ├─ admin_routes.py      Admin-only (localhost or X-API-Key)
│  ├─ export_routes.py     CSV/JSON export (require_tenant, table allowlist)
│  └─ ... (dashboard, block_probability_lab, solo_mining, energy_advisor, etc.)
├─ axe_fleet/              Fleet management (registry, scanner, connector, routes)
├─ agents/                 Opportunity engine, solo mining advisor
├─ mobile/                 React Native companion (Expo SDK 57, TypeScript)
├─ static/src/             Frontend JS fragments (zero-bundler, MANIFEST-ordered)
├─ templates/              Jinja2 dashboard templates
├─ tests/                  227 Python + 17 JS + 53 E2E spec files
└─ scripts/                Build, CI, validation, deployment helpers
```

## Security Scores (0-10)

| Area | Score | Notes |
|------|-------|-------|
| JWT / Authentication | 9 | PyJWT HS256, fail-loud on missing SECRET_KEY, proper blacklist, token type validation |
| Tenant Isolation | 9 | All routes use @require_tenant, DB queries filter by tenant_id, session data scoped |
| Payment Security | 9 | Fail-closed gates, HMAC-SHA256 constant-time, atomic fulfillment, idempotency ledger |
| Device Command Safety | 10 | 3-layer gate (policy + staleness + confirmation), audit mandatory, dry_run default |
| SQL Injection | 9 | All queries parameterized; f-strings only on validated allowlists with nosec comments |
| Secret Handling | 8 | No hardcoded secrets; ephemeral random on missing SECRET_KEY (documented boot warning) |
| Rate Limiting | 7 | Per-process in-memory; auth endpoints at 10/min; no distributed enforcement |
| SQLite Concurrency | 8 | WAL mode, busy_timeout=3000, PRAGMA synchronous=NORMAL; single-writer limitation accepted |
| CSP / Headers | 8 | Full CSP, nosniff, SAMEORIGIN, no-referrer; unsafe-inline needed for boot script |
| Input Validation | 9 | Table/column allowlists, type checking, no eval/exec/os.system in app code |
| Honest Telemetry | 10 | Stale badges, no fabricated data, fail-closed on API failures, language audit in docs |
| Dependency Security | 7 | requirements.txt pinned but needs CVE scan; node_modules present |

**Overall: 8.6 / 10** — Mature security posture with well-documented design decisions.

## Top 10 Issues (by risk)

### 1. app.py monolith size (8800+ lines) — MEDIUM
- **File**: `app.py`
- **Risk**: Cognitive load, merge conflicts, testing difficulty
- **Action**: NOT worth redesigning now. The file has clear sections and the existing route extraction (13 blueprints) is the right direction. Continue extracting routes incrementally.

### 2. Rate limiting is per-process — MEDIUM
- **File**: `app.py:544-644`
- **Risk**: Multi-worker deployments (gunicorn) allow N× burst (N=workers)
- **Action**: Document as known limitation. Redis-backed limiter is a future enhancement, not critical for current single-process deploys.

### 3. CSP uses unsafe-inline for script-src — MEDIUM
- **File**: `app.py:695-727`
- **Risk**: XSS via inline injection if HTML templating has a flaw
- **Action**: Document. Future: nonce-based inline scripts. Low priority since all rendering uses Jinja2 autoescaping.

### 4. Backup .js/.css files in static/ — LOW
- **Files**: `static/app.js.bak`, `static/app.js.backup.*`, `static/style.css.bak2`, `static/style.css.*.backup`
- **Risk**: Served as static files; potential information disclosure
- **Action**: GREEN — delete backup files and add to .gitignore.

### 5. Missing hypothesis in venv (not in requirements.txt) — LOW
- **File**: `requirements-dev.txt` has `hypothesis==6.170.8` but it wasn't installed
- **Risk**: 2 test files fail to collect, reducing test coverage
- **Action**: GREEN — ensure dev dependencies are installed in CI and document in CLAUDE.md.

### 6. SECRET_KEY ephemeral fallback — LOW
- **File**: `app.py:208` — `os.urandom(32).hex()` when SECRET_KEY not set
- **Risk**: Token invalidation on restart; multi-worker mismatch
- **Action**: Already has boot warning. Document in operator guide.

### 7. No CSRF token for browser forms — LOW
- **File**: `templates/dashboard.html`
- **Risk**: Low — the dashboard uses SPA pattern with JWT auth headers, not form-based sessions
- **Action**: Not applicable for JWT-authenticated API calls.

### 8. SQLite single-writer bottleneck — LOW
- **Files**: All services using `get_db()`
- **Risk**: Under heavy concurrent writes, WAL + busy_timeout may still timeout
- **Action**: Documented. PostgreSQL readiness module exists (`services/postgres_readiness.py`).

### 9. Dead code: core/registry/device_registry.py (read-only) — LOW
- **File**: `core/registry/device_registry.py`
- **Comment**: "Does not write `devices` table. The class remains until a migration."
- **Action**: GREEN — add docstring clarifying legacy status.

### 10. E2E test coverage gaps — LOW
- **Files**: `tests/e2e/` — 53 specs exist but many test narrow paths
- **Risk**: UI regressions in complex flows (settings, multi-tenant switching)
- **Action**: GREEN — add targeted E2E tests for critical flows.

## What NOT to Redesign

1. **app.py monolith split**: The existing blueprint extraction pattern is correct. A full rewrite would introduce regressions across 5246 tests.
2. **SQLite → PostgreSQL migration**: The readiness module exists but the migration is high-risk and unnecessary for the current deployment model.
3. **Frontend framework migration (Vanilla JS → React/Vue)**: The zero-bundler pattern works, is tested, and has drift prevention. No business case for migration.
4. **Payment provider replacement**: Both providers (Lemon Squeezy, BTCPay) are properly gated and disabled. Replacing them adds no value until checkout is activated.
5. **Mobile architecture (Expo)**: Well-structured with proper security patterns. No reason to migrate.

## Documentation vs Code Divergences

1. **README badge says "2651 pytest + 1401 JS core"** but actual counts are 5246 pytest + 1834 JS. README is stale.
2. **README architecture diagram** is accurate but simplified (doesn't show all 70+ service modules).
3. **docs/ARCHITECTURE.md** may need update to reflect recent fleet telemetry and pool intelligence additions.
