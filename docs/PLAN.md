# docs/PLAN.md — Prioritized Improvement Tasks

**Date**: 2026-12-07
**Branch**: `claude/auto-improve`
**Model allocation**:
- GREEN/mechanical tasks: haiku (docs, lint, dead code, test additions)
- YELLOW/refactoring tasks: opus (architecture decisions, test coverage)
- RED/security tasks: opus (payments, JWT, tenants, hardware)

## Task List (ordered by risk × effort)

### GREEN Tasks (execute directly on claude/auto-improve)

| # | Task | File(s) | Effort |
|---|------|---------|--------|
| G1 | Update README test badge (2651→5246 pytest, 1401→1834 JS) | README.md:12 | 5min |
| G2 | Delete backup files in static/ | static/*.bak, static/*.backup.* | 5min |
| G3 | Delete backup templates | templates/*.backup | 5min |
| G4 | Add .gitignore entries for backup files | .gitignore | 5min |
| G5 | Add test for hypothesis availability (ensure dev deps) | tests/conftest.py or CLAUDE.md | 5min |
| G6 | Add docstring to core/registry/device_registry.py clarifying legacy status | core/registry/device_registry.py | 5min |
| G7 | Remove orphaned .tmp-issue-mobile.md | tests/.tmp-issue-mobile.md | 1min |

### YELLOW Tasks (execute on claude/auto-improve, with tests before/after)

| # | Task | File(s) | Effort |
|---|------|---------|--------|
| Y1 | Document rate-limiting per-process limitation in DEPLOYMENT_OPS.md | docs/DEPLOYMENT_OPS.md | 10min |
| Y2 | Document SECRET_KEY ephemeral behavior in operator guide | docs/OPERATOR_QUICKSTART.md or DEPLOYMENT_OPS.md | 10min |

### RED Tasks (separate branches, do NOT merge)

| # | Task | Branch | Risk | Files |
|---|------|--------|------|-------|
| R1 | CSP nonce-based inline scripts | claude/red-csp-nonce | MEDIUM | app.py, templates/dashboard.html |
| R2 | Redis-backed rate limiting | claude/red-redis-ratelimit | MEDIUM | app.py, requirements.txt, config.py |

**Note**: R1 and R2 are future enhancements, not blockers. They are documented here for completeness but are low priority given the current deployment model (single-process, self-hosted).

## Execution Order

1. G1-G7 (all GREEN, independent, can batch)
2. Y1-Y2 (YELLOW, sequential)
3. R1 (RED — branch only, design + tests, no merge)
4. R2 (RED — branch only, design + tests, no merge)

## Rollback Plan
- All GREEN changes are trivially revertible (delete commits or revert)
- YELLOW changes are documentation-only
- RED changes live in isolated branches; abandoning a branch = rollback
