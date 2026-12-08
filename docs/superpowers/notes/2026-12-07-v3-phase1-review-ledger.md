# SDD ledger — plan: docs/superpowers/plans/2026-12-07-react-v3-phase1-foundation.md

Spec: docs/superpowers/specs/2026-12-07-react-v3-design.md
Branch: claude/v2-upgrade (user chose current branch; no worktree). Start HEAD: 0b038bd

## Pre-flight scan

| Pair / task | Produces vs consumes | Finding |
|---|---|---|
| T1 ↔ T2 | T1 serves web/dist; T2 builds it and re-runs T1 tests | consistent |
| T2 ↔ T3 | T2 creates web/index.html; T3 adds Google Fonts `<link>` there | T3 file list omits web/index.html |
| T3 ↔ T5 | Reading/freshness/formatAge signatures | consistent |
| T4 ↔ T5 | useSnapshot {data,error,lastOkAtMs}, ApiError | consistent |
| T5 ↔ T6 | MODULES, Shell.tsx, TopBar.tsx | consistent |
| T2 ↔ T8 | both modify .github/workflows/ci.yml job `v3-web` | T8 extends T2's job; consistent |
| T1–T6 ↔ T8 | E2E consumes all | consistent |
| T1 self | tests vs code | consistent |
| T2 self | `grep -L "<script>"` check matches only bare inline `<script>` | acceptable |
| T3 self | consistent once index.html allowed |
| T4 self | consistent |
| T5 self | spec prose says "13 módulos" but spec §6 table + plan list 14 ids | see ruling |
| T6 self | consistent |
| T7 self | consistent |
| T8 self | consistent |

Ruling: T3 may modify web/index.html for the fonts link — plan text mandates the link there — cost if wrong: trivial.
Ruling: registry has 14 modules (incl. administracao) per spec §6 table — the table is the authoritative listing — cost if wrong: drop one entry.

## Progress
Task 1: dispatched (BASE 0b038bd, implementer a4e7396977be4d6f8, model sonnet)
Task 1: implementer DONE_WITH_CONCERNS 8f7e7e6 (cache-header exception for /v3/assets added beyond brief; RED captured post-hoc). Reviewer a9efac0e0008401e4 dispatched (sonnet).
Task 1: review → Needs fixes (2 Important: vacuous traversal tests; 304 strips immutable). Fix round 1 dispatched to implementer.
Task 1: minor (deferred): fixtures set app.config["TESTING"]=True without restoring (use monkeypatch.setitem)
Task 1: minor (deferred): no route-level test that V3_SENTRY_DSN reaches /v3 CSP (app.py:80)
Task 1: minor (deferred): files in dist root (e.g. favicon) not served; /v3/<x>.ext returns index.html
Task 1: minor (deferred): 503 response CSP/no-store untested
Task 1: ⚠️ resolved by controller: before_request rate_limit exempts /static but not /v3/assets → v3 asset loads count against per-minute limit. Real but low impact in phase 1 → minor (deferred): exempt /v3/assets like /static
Ruling: /v3/..%2fsecret.txt returns index.html (200) not 404 — plan Review Focus 4's intent is no file disclosure; catch-all never touches filesystem, test asserts sentinel absent — cost if wrong: one-line abort for '..' segments.
Task 1: fix round 1/5 (2 addressed, 0 open; commits 8f7e7e6..46ebf30)
Task 1: complete (commits 0b038bd..46ebf30, review clean)
Task 2: dispatched (BASE 46ebf30, implementer ad2aa2b40e6ce8530, model sonnet)
Task 2: implementer DONE_WITH_CONCERNS 0adba36 (Vitest 3 chain has 2 critical dev advisories).
Ruling: upgrade web/ to Vitest 4 and add npm audit --audit-level=high to v3-web CI — repo CI enforces high-level audit; plan's Vitest 3 pin was not from spec — cost if wrong: minor API churn in test config.
Task 2: Vitest 4 fix b9b7daa, audit 0 vulns. Reviewer a20ee7a364c50837f dispatched (sonnet), range 46ebf30..b9b7daa.
Task 2: ⚠️ resolved by controller: dist/index.html has only external module script, dist contains only index.html + assets/.
Task 2: minor (deferred): `lint` aliases typecheck (no real linter); `test` script is watch-mode `vitest` (CI uses --run); vitest/globals redundant in tsconfig
Task 2: complete (commits 46ebf30..b9b7daa, review clean)
Task 3: dispatched (BASE b9b7daa, implementer a68ea4a7427a1c55e, model sonnet)
Task 3: implementer DONE b3c501d. Controller found: Vite walks up to ~/postcss.config.js + ~/tailwind.config.js (user home) → machine-dependent build; fix with css.postcss inline config in vite.config.ts (add to fix round).
Task 3: review → Approved (0 Critical/Important). Controller gap (PostCSS walks to $HOME) → fix round 1 dispatched.
Task 3: minor (deferred): unknown state shows both "sem horário" and "idade desconhecida" (redundant)
Task 3: minor (deferred): null value with fresh ts labeled "ao vivo" — consider "sem valor" state
Task 3: minor (deferred): formatAge lacks NaN/Infinity guards; tiny positive ts (e.g. 1) shows "há 500000 h" instead of unknown; no far-future skew limit
Task 3: minor (deferred): missing tests (NaN, negative, formatAge 59/60/3599/3600, Reading with ts=0/future)
Task 3: minor (deferred): Reading uses plain divs — no dl/role=group linking label↔value
Task 3: carry to Task 5: Reading age only updates on re-render — shell must supply a ticking nowMs (1 s clock)
Task 3: fix round 1/5 (1 addressed, 0 open; commits b3c501d..2adc4f6)
Task 3: complete (commits b9b7daa..2adc4f6, review clean)
Task 4: dispatched (BASE 2adc4f6, implementer a68255a6c8f807768, model sonnet)
Task 4: implementer DONE fe77032 (worker/pool typed as Record<string,unknown>|null — Task 5 will need specific fields). Reviewer a563c54eb839a08af dispatched (sonnet).
Task 4: review → Approved with follow-ups (2 Important: worker/pool must be optional for tenant-scoped snapshot; document ts=0). Fix round 1 dispatched.
Task 4: minor (deferred): placeholderData keepPreviousData is a no-op for fixed key
Task 4: minor (deferred): refetchIntervalInBackground false — polling pauses in hidden tabs (age stays honest); confirm for wall displays
Task 4: minor (deferred): hook tests don't assert ApiError status/instanceof, recovery, network TypeError, non-JSON 200, 401
Task 4: minor (deferred): no X-License-Key header (legacy sends it) — comment for PRO endpoints
Task 4: fix round 1/5 (2 addressed, 0 open; commits fe77032..c112393). ts=0→unknown confirmed in freshness.ts (Task 3 review).
Task 4: complete (commits 2adc4f6..c112393, review clean)
Task 5: dispatched (BASE c112393, implementer a4afd83962a7e6be4, model opus). Rulings carried: 1 s ticking clock; status-strip sources (worker.hashrate, all_workers.length, max axe_fleet telemetry.temperature in [-40,150], worker.lastSubmission); verdict copy; react-router basename /v3.
Task 5: implementer DONE_WITH_CONCERNS 8e0f3b7 (53/53 tests; no live visual check — sandbox blocks port binding; 6th verdict "Hashrate não informado"; legacy anchors in hidden modules may not scroll; stale threshold).
Ruling: v3 stale threshold = 150 s (legacy 39b-dashboard.js:229 "snapshotAge > 150") for the shell/status-strip snapshot freshness — v3 must not flag stale where legacy does not, during coexistence — cost if wrong: one constant. Apply in Task 5 fix round.
Ruling: 6th verdict "Hashrate não informado" accepted — honest-telemetry: absence named, not guessed — cost if wrong: drop one branch.
Ruling: deep links into hidden legacy modules accepted for phase 1 (PendingSection is a bridge; page+anchor correct) — cost if wrong: legacy hash handler later.
Task 5: reviewer ae6fa4f61262dff29 dispatched (sonnet), range c112393..8e0f3b7.
Task 5: review → Approved (0 Critical/Important; ⚠️ 375 px → Task 8; role/density selector + open-alerts count in top bar not in phase-1 brief → later phase).
Ruling: reviewer Minor 1 (verdict "Minerando" green while top bar says "sem conexão") promoted to fix round — contradicts honest-telemetry constraint (state shown must match data health) — cost if wrong: one extra branch.
Task 5: minor (deferred): aria-controls on inactive tabs points at absent panels (SectionTabs.tsx)
Task 5: minor (deferred): top bar sticky only ≥768 px — document
Task 5: minor (deferred): sections sharing one legacy anchor (Carteira ×3, Painel ×2; Upgrade BTC is a modal) — per-section note
Task 5: minor (deferred): no test guarding legacyAnchor ids against templates/dashboard.html drift
Task 5: minor (deferred): .strip .reading__value ellipsis can clip digits at 375 px
Task 5: minor (deferred): useNow re-renders whole Shell each second — move clock to context before module content mounts
Task 5: minor (deferred): maxFleetTemperature falls back to _telemetry/device.temperature (mirrors services/sse.py) beyond controller decision
Task 5: fix round 1 dispatched to implementer (stale 150 s; verdict on connection error).
Task 5: fix round 1/5 (2 addressed, 0 open; commits 8e0f3b7..ecc3bdd)
Task 5: minor (deferred): no test asserts strip__verdict--down class (tone only checked via text)
Task 5: complete (commits c112393..ecc3bdd, review clean)
Task 6: dispatched (BASE ecc3bdd, implementer adfff378cb8d28fa8, model sonnet)
Task 6: implementer DONE a78431d (75/75 tests). Reviewer dispatched (sonnet), range ecc3bdd..a78431d.
Task 6: review → Needs fixes (1 Important: Esc/Tab bound only to input; focus leaving input breaks modal). ⚠️ 375 px + axe → Task 8.
Task 6: minor (deferred): backdrop test lacks focus-return assertion (fold into fix round: cheap)
Task 6: minor (deferred): after select, focus goes to ⌘K button not new section
Task 6: minor (deferred): Enter during IME composition navigates (isComposing guard)
Task 6: minor (deferred): onMouseMove setActive may fight keyboard scrolling
Task 6: minor (deferred): aria-expanded true on empty list; role=status pre-mounted; duplicate names; no Home/End
Task 6: minor (deferred): combining-mark regex uses literal invisible chars — use ̀-ͯ
Task 6: minor (deferred): no tests for contenteditable gating, Tab trap, focus after Enter; single-substring matching
Task 6: fix round 1 dispatched to implementer.
Task 6: fix round 1/5 (1 addressed + 2 cheap minors, 0 open; commits a78431d..82eabc8)
Task 6: minor (deferred): focus leaving dialog via programmatic blur/window switch leaves Tab unhandled (no global focus trap)
Task 6: complete (commits ecc3bdd..82eabc8, review clean)
Task 7: dispatched (BASE 82eabc8, implementer afded543671baba48, model sonnet)
Task 7: implementer DONE_WITH_CONCERNS be06caa (9 new tests; full suite 5320 pass 86.55% outside sandbox; 49 panels+3 pages, 53 specs, 187 /api routes; API column sparse — mapping lives in static/src/*.js; spec column heuristic; app import runs init_db → CLI sets temp DB_PATH).
Task 7: review → Needs fixes (2 Important: API column empty for 48/49 panels because static/src/*.js not scanned; spec-legado matching too narrow).
Task 7: minor (deferred): fallback function names (CSS class/id) when no eyebrow
Task 7: minor (deferred): test_cli_does_not_touch_real_db_env is vacuous (string check) — fold into fix round
Task 7: minor (deferred): mkdtemp never cleaned; init_db may write other relative paths (unchecked)
Task 7: fix round 1 dispatched to implementer.
Task 7: fix round 1/5 (3 addressed, 1 new Important open — filename↔data-module fallback tier guesses attribution; commits be06caa..b11c2e6)
Task 7: minor (deferred): data-module spec match links spec to every panel of module without per-cell marker
Task 7: minor (deferred): by_name merges same-named functions across files (one-hop can pull unrelated block)
Task 7: minor (deferred): _MAX_TOP_INDENT unused; id- prefix match may over-attribute (no collision test)
Task 7: minor (deferred): no check of real-data counts; note that `—` also covers snapshot-fed panels
Task 7: fix round 2 dispatched to implementer.
Task 7: fix round 2/5 (1 addressed, 0 open; commits b11c2e6..8e8d8ef). Final counts: 16/52 rows with route, 45/52 with spec, 57 unassigned routes (manual attribution in phase 2).
Task 7: complete (commits 82eabc8..8e8d8ef, review clean)
Task 8: dispatched (BASE 8e8d8ef, implementer a38edb811e9b68181, model opus — integration + debugging across tasks)
Task 8: implementer DONE_WITH_CONCERNS e613107 (v3 E2E 13/13 ×3 + 65/65 repeat-each=5; pytest 5314 pass 86.45%; JS 1834; flake8 0; vitest 78; legacy dashboard.spec 56/58 — 'status command' needs live poll, pre-existing per earlier E2E comparison). Reviewer dispatched (sonnet), range 8e8d8ef..e613107.
Task 8: review → Approved (0 Critical/Important).
Task 8: ⚠️ resolved by controller: legacy dashboard.spec "status command" failure is pre-existing — earlier full E2E comparison on claude/v2-upgrade (before v3 work) listed "status command ×4" among the 32 pre-existing failures; v3 commits touch no legacy template/JS.
Task 8: minor (deferred): CSP-violation assertion not in every test (move to auto fixture teardown); no negative control proving listener fires
Task 8: minor (deferred): E2E module list is a hand copy of registry (order drift not caught)
Task 8: minor (deferred): 375 px overflow measured with fallback fonts; not checked on /v3/<mod>/<sec>
Task 8: minor (deferred): snapshot-stale.json duplicates snapshot-fresh.json
Task 8: minor (deferred): CI retries: 1 can mask flakes; new v3-web CI job not yet run on GitHub
Task 8: minor (deferred): commit subject capitalized "Playwright" trips commitlint (CI doesn't run it)
Task 8: complete (commits 8e8d8ef..e613107, review clean)
Final review: dispatched (opus) a7bbd318a4b176dc0, range 0b038bd..e613107.
Final review: Needs fixes (2 Important: I-1 strip readings stamped with snapshot ts not source freshness — stale device temp shows "ao vivo"; I-2 parity list omits 13 modal flows incl. Auto-Pilot arm/payment/wallet + hidden admin-audit). Challenged T5 status-strip-sources ruling (no per-source timestamps) — accepted: root of I-1.
Ruling: final fix wave = I-1 + I-2 + folded cheap items (T3 null-value "ao vivo"; anchor↔parity-row test closes T5 anchor-drift minor; future-skew >300 s and ts < genesis → unknown; label "Workers") — reviewer triage — cost if wrong: one extra fix wave of small scope.
Final review: fix wave dispatched (one fixer, opus).
Final review: fix wave DONE_WITH_CONCERNS cdb37ad, a1b4d48 (vitest 97, parity 27, E2E 14, pytest 5338 86.54%; parity 52→67 rows; backend heartbeat-merge edge case out of scope). Scoped re-review dispatched.
Final review: fix wave re-review Clean (commits e613107..a1b4d48).
