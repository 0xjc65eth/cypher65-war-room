# CLAUDE.md — Project Rules for AI Agents

## Project
CYPHER65 War Room — Bitcoin mining operations dashboard (Flask + SQLite + JS + React Native).

## Absolute Prohibitions
- Never read, print, or write `.env`, API keys, SECRET_KEY, BTCPay/MRR/Braiins credentials, or real wallet addresses. Use `.env.example` only.
- Never push, merge, or force to master/main without explicit human order.
- Never execute real device commands, real payments, or production API calls. Only dry-run, mock, or test.
- Never fabricate telemetry data. Honest telemetry: stale badge on failure, never an invented number.
- Never promise profit, block-finding deadlines, or ROI guarantees.

## Test Baseline
```bash
# Python (2650+ tests, >=80% coverage required)
SECRET_KEY=test-secret-0123456789 python -m pytest tests/ --cov=app --cov=helpers --cov=axe_fleet --cov=services --cov=core --cov-fail-under=80 -q

# JS core (1400+ tests)
node --test tests/test_app_js_core.js

# Lint
flake8 app.py helpers.py core/ services/ routes/ axe_fleet/ --max-line-length=120

# E2E
PORT=8766 bash run-e2e.sh --file=dashboard.spec.js
```

## Branch Strategy
- `claude/auto-improve` — GREEN and YELLOW tasks
- `claude/red-<name>` — RED tasks (payments, JWT, tenants, hardware, schema changes), branched from claude/auto-improve, never merged without human review

## Commit Convention
`feat(scope):`, `fix(scope):`, `docs(scope):`, `test(scope):`, `refactor(scope):`, `chore(scope):`

## Key Skills
- `.claude/skills/security-review` — Security audit checklist
- `.claude/skills/test-runner` — Test execution and coverage
- `.claude/skills/honest-telemetry` — Data integrity enforcement
- `.claude/skills/probability-economics-review` — Financial language review
