# docs/PROGRESS.md — Autonomous Improvement Log

## V2 cycle (claude/v2-upgrade) — started 2026-12-07

### Step 0 — environment and advisor
- `claude --version` → **2.1.337 (Claude Code)**, above the 2.1.260 minimum. ✓
- `/advisor fable` → refused: *"Fable 5.2 as the advisor bills to usage credits, which need to be set up for your account."*
- `/advisor` (run by the user) → **"Advisor set to Opus 5.5"**. **Advisor model of record: Opus 5.5.**
- Note: the agent cannot run slash commands itself; the user ran `/advisor` before the session started. Activation message confirmed above.
- Branch: the user instruction says RED branches come from `claude/v2-upgrade`; CLAUDE.md says `claude/auto-improve`. Both point at `7638cbe` at start. **Following the user's explicit instruction** (`claude/v2-upgrade`).
- Coverage floor for this cycle: **86%** (the user's floor), so runs use `--cov-fail-under=86` instead of CLAUDE.md's 80.

### Tools installed this cycle
| Tool | Maintainer | Command | Why |
|------|-----------|---------|-----|
| (none yet) | | | |

### Advisor consultations
| # | Topic | Conclusion |
|---|-------|-----------|
| A1 | Project understanding, vision, priorities (Phase 1) | The verified bugs matter more than the docs. Fix the Sentry CSP bug first (YELLOW). Make `/healthz` report staleness without returning 503 (Render would restart-loop the app). Add a stdlib Prometheus-text metrics endpoint, admin-gated. Clean up template injection. Add SRI only from real hashes. CSP nonce is viable as a RED branch if the grep comes back clean (it did: 11 template + 2 dynamic `onclick`). Redis: don't build. Capture perf/E2E baselines before changing anything. Competitor claims need cited sources. |

| A2 | Roadmap review (Phase 2) | Approved with gates. (1) Isolate the perf script DB via `DB_PATH`. (2) E2.1: replace with literal `{}` and don't delete. (3) HSTS: no ProxyFix in the app, so use `is_cloud_deploy() or request.is_secure`, no preload; grep for camera/geo use first. (4) `/healthz` `age_s` is ~1.7e9 s before the first poll, an invented number, so make it null. (5) Metrics: test that non-loopback access without a key is rejected, and drop the request-counts claim. (6) SRI needs `crossorigin`, and the hash must come from real bytes. (7) Nonce: check ETag/304 and the SW cache, and use Playwright CSP-violation assertions. (8) Run E2E without the real poller. (9) Add rows for access audit, stale alerts and dashboard perf. |

### Baselines (measured 2026-12-07, before any V2 code change)
| Suite | Result |
|-------|--------|
| pytest (unsandboxed, `--cov-fail-under=86`) | **5259 passed, 2 skipped**, coverage **86.49%** (218 s) |
| pytest (inside the agent sandbox) | 5173 passed, 71 failed, 15 errors. **All 86 are sandbox-caused** (`PermissionError` on local port bind, SQLite path). The same 11 files rerun unsandboxed: 223 passed |
| JS core | **1834 passed** |
| flake8 | 0 |
| E2E `dashboard.spec.js` (chromium + mobile-chrome) | **56 passed, 2 failed**. Server started by importing `app` without `__main__`, so no background poller and no external API calls. The 2 failures are "status command shows system state": with no poller the terminal honestly says `OFFLINE` and the test expects `ONLINE`. Caused by the offline mode, not a regression |
| Perf (`scripts/perf_baseline.py --n 300`) | `/` p50 0.616 ms / p95 0.697 ms, 259,065 B. `/api/healthz` p50 0.314 / p95 0.331 ms. `/api/v1/status` p50 0.311 / p95 0.324 ms. `app.js` 864,479 B raw / 235,893 B gzip. `style.css` 279,868 B / 44,516 B gzip |

Difference from the cycle-1 report (5246 passed / 4 skipped / 86.39%): +13 tests and −2 skips. The likely cause is the `hypothesis`-based files now collecting, since `hypothesis` was installed in cycle 1. Not chased.

Why E2E doesn't use `run-e2e.sh`: it starts `python app.py`, which runs the real poller against public APIs on the first cycle. That conflicts with "no production API calls", so V2 uses the poller-free launch described above.

### Decision log (when the agent and the advisor differ, the conservative option wins)
| Question | Agent position | Advisor position | Adopted |
|----------|---------------|------------------|---------|
| Redis-backed rate limiter | Revisit, since multi-process is documented as an option | Don't build it. Prod runs a single process (`python app.py` on Render free), the repo has a $0-infra rule, and `/healthz` already exposes `rate_limit_scope: process`. Trigger to revisit: gunicorn `-w > 1` | **Defer (conservative)**. The trigger is recorded in ROADMAP |
| CSP nonce | Feasible after the grep | Feasible as RED if the only handlers are the template ones | **RED branch `claude/red-csp-nonce`**. `style-src 'unsafe-inline'` stays (170 `style=` attributes) |
| `/healthz` when data is stale | Considered returning 503 | Keep 200 and add `stale`/`degraded` fields, otherwise upstream outages cause restart loops | **Keep 200 and add fields** |

### Verified findings (Phase 1, checked in code)
1. **Frontend Sentry is silently dead** when `SENTRY_DSN` is set. `templates/dashboard.html:20` loads `https://browser.sentry-cdn.com/...`, but the CSP in `app.py:711-722` doesn't allow that origin in `script-src`, and the ingest host isn't in `connect-src`.
2. `/healthz` always returns `ok: true`. It computes `age_s` but has no staleness verdict.
3. There is no metrics endpoint (Prometheus/OpenMetrics). The data exists in `services/sli.py` and `services/error_tracker.py`, but only as admin JSON.
4. `window.SETTINGS_CACHE = {{ settings_json|safe ... }}` (`templates/dashboard.html`) is dead code: `settings_json` is never passed. It's a latent XSS sink.
5. The CDN scripts (Chart.js, Sentry) have no SRI `integrity` attribute.
6. `index()` passes `address=`/`worker=`, but the template reads `btc_address`/`worker_name`, so the boot globals are always empty. The JS falls back to `snap.btc_address`. **Not changed**: "boots empty" matches the honest-telemetry wallet policy, and this is wallet-adjacent.

### Task log (V2)
| ID | Task | Class | Status | Commit | Notes |
|----|------|-------|--------|--------|-------|
| E3.1 | In-process perf baseline script | 🟢 | DONE | `eac6a4e` | DB isolated via `DB_PATH`. `/api/snapshot` doesn't exist (`bench_api.py` targets it, see E3.4) |
| E1.1 | Sentry CSP fix | 🟡 | DONE | `75df118` | `services/security_headers.py`. Without a DSN the policy is byte-identical. A malformed DSN adds nothing. 10 tests |
| E2.1 | Remove dead `settings_json\|safe` sink | 🟢 | DONE | `7f1fe5f` | Replaced with a literal `{}` (identical render). Test forbids `\|safe` in inline scripts. E2E unchanged (56/2) |
| E1.2 | `/healthz` freshness verdict | 🟢 | DONE | `2d966bd` | `status`/`stale`/`stale_after_s=3×POLL_INTERVAL`. Still 200. `age_s` is null before the first poll |
| E2.2 | HSTS + Permissions-Policy | 🟡 | DONE | `de0f47f` | HSTS only if `request.is_secure or is_cloud_deploy()`. No includeSubDomains/preload |
| E1.3 | `/api/admin/metrics` (Prometheus text) | 🟡 | DONE | `d99f256` | Stdlib only. Admin gate tested for proxied, non-loopback and wrong-key requests. Unknown values omitted |
| E2.3 | SRI on CDN scripts | 🟡 | PARTIAL | `c2eccf9` | Chart.js: sha384 from the npm tarball, matching jsDelivr. URL moved to the published `chart.umd.js`, because jsDelivr warns against SRI on its generated `.min`. Chromium: `window.Chart` loads, 0 console errors. **Sentry deferred**: its bundle isn't in the npm tarball, so there's no independent second source |

#### Checkpoint after 7 tasks
- pytest **5294 passed, 2 skipped**, coverage **86.53%** (baseline 5259 / 86.49%)
- JS 1834 ✓ · flake8 0 · E2E dashboard 56 passed / 2 failed (same pre-existing offline-mode failures as the baseline)
- Pending: E2.4 RED CSP nonce branch, Phase 4 validation, V2_REPORT

---

## Cycle 1 (claude/auto-improve) — historical record

## Session Info
- **Date**: 2026-12-07
- **Branch**: `claude/auto-improve` (from master)
- **Advisor**: ~~`/advisor` command not available in this environment.~~ **SUPERSEDED (V2 cycle):** advisor is now active (Opus 5.5), see top of file.

## Tools Installed
| Tool | Maintainer | Status |
|------|-----------|--------|
| Playwright | Microsoft | Already installed (v1.62.0) |
| MCP GitHub | GitHub/Anthropic | Not installed — no MCP server configuration needed for local audit |
| Context7 | N/A | Not installed — not needed for local audit cycle |

**Note**: MCP GitHub and Context7 are external MCP servers. This audit cycle operates locally on the codebase without needing live GitHub API or context retrieval services. Playwright is already available.

## Baseline
- **Python tests**: 5246 passed, 4 skipped (178s)
- **JS tests**: 1834 passed (1s)
- **Flake8**: 0 errors (clean)
- **Coverage**: 86.39% (floor: 80%)
- **E2E**: Not run (requires server; baseline from CI)

## After Changes
- **Python tests**: 5246 passed, 4 skipped (230s) — no regressions
- **JS tests**: 1834 passed — no regressions
- **Coverage**: 86.39% — unchanged

## Task Log
| # | Task | Classification | Status | Notes |
|---|------|---------------|--------|-------|
| G1 | Update README test badge | GREEN | DONE | 2651→5246 pytest, 1401→1834 JS |
| G2 | Delete static/ backup files | GREEN | DONE | 6 files removed (local only, already gitignored) |
| G3 | Delete template backups | GREEN | DONE | 2 files removed |
| G4 | Add .gitignore entries | GREEN | DONE | static/*.backup, templates/*.backup |
| G5 | Ensure hypothesis installed | GREEN | DONE | Installed from requirements-dev.txt |
| G6 | Legacy docstring for device_registry | GREEN | SKIPPED | Already has clear legacy docstring |
| G7 | Remove .tmp-issue-mobile.md | GREEN | SKIPPED | File not found (already cleaned) |
| Y1 | Document rate-limit per-process | YELLOW | DONE | Added to DEPLOYMENT_OPS.md |
| Y2 | Document SECRET_KEY ephemeral | YELLOW | SKIPPED | Already documented in DEPLOYMENT_OPS.md |

## Commits
1. `0cd37b7` — docs: add audit cycle artifacts and update stale test counts
2. `8441cb6` — docs(deployment): document per-process rate limiting limitation

## RED Branches
None created. R1 (CSP nonce) and R2 (Redis rate limit) are future enhancements documented in PLAN.md but not implemented — the current deployment model (single-process, self-hosted) does not require them.

## Advisor Consultations
| Task | Query | Conclusion |
|------|-------|-----------|
| All | Advisor unavailable | Proceeding with conservative defaults |
