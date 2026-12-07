# docs/V2_REPORT.md — CYPHER65 War Room V2 cycle

**Date**: 2026-12-07 · **Branch**: `claude/v2-upgrade` (from `7638cbe`) · **RED branch**: `claude/red-csp-nonce`
**Advisor of record**: Opus 5.5. `/advisor fable` was refused for lack of usage credits; see PROGRESS.md, Step 0.
**Nothing was pushed or merged.**

## 1. What changed and why

| # | Change | Why | Commit |
|---|--------|-----|--------|
| 1 | **Frontend Sentry CSP fix** (verified in Chromium, A4) | **Real bug found in this cycle.** With `SENTRY_DSN` set, the dashboard loaded the Sentry SDK from `browser.sentry-cdn.com`, but the CSP allowed neither that origin nor the ingest host, so browser error capture was silently dead. `build_csp()` now adds both origins for a validated DSN. A malformed DSN adds nothing; with no DSN the policy is byte-identical | `75df118` |
| 2 | `/healthz` freshness verdict | It used to say `ok: true` forever and reported a ~1.7e9-second `age_s` before the first poll, an invented number. Now it reports `status`/`stale`/`stale_after_s` and `age_s: null` when there's no data. It stays HTTP 200 so a provider outage can't restart-loop the app on Render | `2d966bd` |
| 3 | `GET /api/admin/metrics` (Prometheus text) | There was no standard metrics export, and VISION gap (a) calls for one. It's stdlib-only, admin-gated (proxied, non-loopback and wrong-key requests are rejected, all tested), and unknown values are omitted rather than zero-filled | `d99f256` |
| 4 | HSTS (HTTPS or cloud only) + Permissions-Policy | The security checklist called for HSTS. The app has no ProxyFix, so the HSTS condition is `request.is_secure or is_cloud_deploy()`. The plain-HTTP LAN self-host never gets an HSTS pin | `de0f47f` |
| 5 | SRI on Chart.js | The hash is computed from the npm tarball and matched jsDelivr's bytes independently. The URL moves to the published `chart.umd.js`, because jsDelivr's generated `.min` file carries "Do NOT use SRI" in its header | `c2eccf9` |
| 6 | Removed dead `settings_json\|safe` in an inline `<script>` | A latent XSS sink that was never fed. It's replaced by its literal render (`{}`), so behavior is identical | `7f1fe5f` |
| 7 | `scripts/perf_baseline.py` | It gives a reproducible before/after measurement and isolates the DB so it never touches operator data | `eac6a4e` |
| 8 | VISION, ROADMAP, PROGRESS, CHANGELOG, README badge, `DEPLOYMENT_OPS.md` health/metrics section | Phases 1, 2 and 4 deliverables | `3f1f475`, `249a619`, `752c86c`, final docs commit |

## 2. Before / after (measured, same machine)

| Metric | Before (`7638cbe`) | After (`claude/v2-upgrade`) |
|--------|--------------------|-----------------------------|
| pytest | 5259 passed, 2 skipped | **5294 passed, 2 skipped** (+35 new tests) |
| Coverage | 86.49% | **86.55%** on the final run (86.53% on the run before; floor 86% enforced with `--cov-fail-under=86`) |
| JS core | 1834 passed | 1834 passed |
| flake8 | 0 | 0 |
| E2E `dashboard.spec.js` (chromium + mobile) | 56 passed / 2 failed | 56 passed / 2 failed (the same 2, see §5) |
| `GET /` p50, range of 3 runs | 0.729–1.359 ms | 0.641–1.205 ms |
| `GET /api/healthz` p50, range of 3 runs | 0.439–0.630 ms | 0.332–0.766 ms |
| `app.js` gzip | 235,893 B | 235,893 B |

The ranges overlap, so there is **no measurable performance difference** (3 runs each on a machine under variable load, not tested for significance). This cycle's goal was correctness and observability, not speed.

Note on the old baseline: cycle 1 reported 5246 passed / 4 skipped / 86.39%. The difference is most likely the `hypothesis` test files now collecting. Inside the agent sandbox the suite shows 71 failures and 15 errors, **all** sandbox-caused (local port binding is blocked). The same files pass unsandboxed. Enable `sandbox.network.allowLocalBinding: true` to run them in-sandbox.

**RED branch** (`claude/red-csp-nonce` @ `11aa3bf`): pytest 5309 passed / 2 skipped, 86.55%; JS 1834; flake8 0; Playwright 126 passed / same 2 pre-existing failures across dashboard, alert-center, auth, terminal and the new `csp-nonce` spec.

**Sentry fix, browser evidence** (DSN set only on the module global so the backend SDK stays off; ingest intercepted with `page.route`, so nothing left the machine):

| Code | `window.Sentry` | Events reaching (intercepted) ingest | CSP violations |
|------|-----------------|--------------------------------------|----------------|
| `7638cbe` before | `undefined` | 0 | `script-src-elem https://browser.sentry-cdn.com/8.30.0/bundle.min.js` |
| `claude/v2-upgrade` | `object` | 4 | none |
| `claude/red-csp-nonce` | `object` | 4 | none |

## 3. Advisor decisions (full log in PROGRESS.md)

| # | Decision |
|---|----------|
| A1 | Fix the verified bugs before writing docs. `/healthz` must never return 503 when stale (restart-loop risk). **Redis rate limiter stays deferred**: production is a single HTTP process (`python app.py`) under a $0-infra rule. Trigger to revisit: any deploy with more than one HTTP worker |
| A2 | Isolate the perf script DB. Make `age_s` null instead of fake. HSTS via `is_cloud_deploy()` because there's no ProxyFix. Test the metrics gate against a proxied request. Run E2E without the real poller ("no production API calls") |
| A3 | Nonce: mint lazily, script-src only, keep `'unsafe-inline'` as the CSP1 fallback (described as "neutralized", not "removed"), convert the handlers first, and accept only after Playwright clicks every converted control with 0 violations |
| A4 | Verify Sentry in a real browser (done, table above). Check the SW against the RED cache-key bump (network-first, so it suffices). Grep E2E for inline-script injection (found `accessibility.spec.js`; fixed on RED in `11aa3bf`). Report perf as measured ranges. Add operator docs (`DEPLOYMENT_OPS.md` → "Saúde e métricas") |
| Disagreements | I initially leaned toward revisiting Redis and toward a 503 on stale. In both cases the advisor's more conservative position was adopted |

## 4. RED branch — risk and recommendation

**`claude/red-csp-nonce`** (`1a88d98`, `337caf3`, `838991f`, `11aa3bf`). Details are in `docs/RED_CSP_NONCE.md` on that branch.
- **Effect**: per-request nonce in `script-src`. CSP2+ browsers now block injected inline scripts; this is proven in Chromium by a negative-control test. `style-src 'unsafe-inline'` is unchanged.
- **Risk**: low to medium. The main risk is a future inline `<script>` added without `nonce=`, which would fail in browsers. Mitigation: a test asserts every inline script on `/` carries the header's nonce, and another forbids `on*=` attributes.
- **Found and fixed in A4:** `tests/e2e/accessibility.spec.js` injected axe with `addScriptTag` (an inline script), which the nonce correctly blocked. It now uses `page.evaluate`, and the CSP stays active. Passed 4/4 over two repeats on both branches.
- **Recommendation**: **merge after human review**, after running the **full 53-spec E2E suite** on the branch (only 6 specs ran) and a manual pass on Firefox and Safari. Only Chromium (desktop and mobile emulation) was exercised. Rollback: drop the branch or revert its commits.

## 5. Unresolved problems

1. **E2E "status command shows system state"** fails in both projects, before and after. The cause is environmental: E2E ran without the background poller to avoid external API calls, so the terminal honestly reports `OFFLINE` and the test expects `ONLINE`. `run-e2e.sh` starts the real poller against public APIs; making it offline-capable is a backlog item.
2. **Sentry SRI** isn't pinned. Its bundle has no independent second source (it isn't in the npm tarball), and pinning a single fetch would just be trust-on-first-use.
3. **`scripts/bench_api.py`** benchmarks `/api/snapshot`, which doesn't exist (E3.4).
4. **E2E flakiness**: `accessibility.spec.js` failed once per project on different branches, then passed 4/4 on repeat on both. It's flaky and needs investigation.
5. **The local Python env doesn't match the pins.** It's a shared global interpreter with older requests/PyJWT/cryptography and many unrelated CVEs. `requirements.txt` itself audits clean. `pywebpush` and `sentry-sdk` aren't exact pins.
6. **npm audit**: 6 moderate (`fast-uri`, dev tooling), below the CI gate. Pre-existing.
7. Backlog in ROADMAP: stale-data alert (E1.6), admin access audit check (E2.6), CI coverage floor at 86 (E2.5, a CI change that needs human review), freshness badge in the UI and mobile (E4.1/E4.2), ntfy channel, Umbrel packaging, and the batch dry-run plan (RED).

## 6. Requires human validation

| Item | Why |
|------|-----|
| Real hardware (Bitaxe/NerdQaxe/ASIC) | No device commands were executed. All paths are tested with mocks only |
| Real BTCPay payment and webhook | No payment code was touched. End-to-end settlement still needs a real instance and the reconciliation runbook |
| Legal review of licences, trademarks and financial language | VISION/ROADMAP avoid profit, ROI and block-time promises, but a human or legal review is still required |
| RED branch merge | Full E2E suite on the branch plus a cross-browser check (Firefox/Safari) before merging `claude/red-csp-nonce` |
| Sentry in production | Verified in Chromium with intercepted ingest. Confirm with the real DSN that events arrive in the Sentry project |
| HSTS on the real domain | Confirm Render serves HTTPS only before relying on `max-age=31536000` |
