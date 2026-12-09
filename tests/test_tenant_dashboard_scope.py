"""A signed-in account's dashboard must load its own snapshot, not the operator's."""

from pathlib import Path

SRC = Path(__file__).resolve().parents[1] / "static" / "src"


def test_snapshot_fetch_carries_the_session():
    code = (SRC / "39b-dashboard.js").read_text()
    body = code[code.index("async function fetchSnapshot()"):]
    body = body[: body.index("finally")]
    assert "authFetch('/api/snapshot')" in body
    assert "await fetch('/api/snapshot')" not in body


def test_named_accounts_do_not_open_the_operator_live_stream():
    code = (SRC / "40-app-logic.js").read_text()
    idx = code.index("new EventSource('/api/stream')")
    guard = code[idx - 600: idx]
    assert "_sseNamedTenant" in guard and "!_sseNamedTenant" in guard


def test_named_tenant_snapshot_is_scoped(monkeypatch):
    import app as app_module
    from services.auth import create_token

    flask_app = app_module.app
    # Sign and verify with the same secret, inside an app context (see
    # tests/test_tenant_b2_isolation.py::_bearer).
    monkeypatch.setitem(flask_app.config, "JWT_SECRET_KEY", "scope-test-secret-0123456789abcdef")
    with flask_app.app_context():
        token = create_token(subject="scope-tenant")
    with flask_app.test_client() as c:
        body = c.get("/api/snapshot", headers={"Authorization": f"Bearer {token}"}).get_json()
    assert body["data_scope"] == "global_public+tenant_fleet"
    assert "worker" not in body
    assert isinstance(body["alerts_recent"], list)
