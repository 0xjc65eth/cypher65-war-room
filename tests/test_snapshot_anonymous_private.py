"""/api/snapshot never hands operator-private data to a caller without login.

Security finding (cycle 1): with auth enforced, an anonymous remote caller
used to resolve to the operator's "default" tenant and received btc_address,
account, worker, lightning and the operator's recent alerts. Now it resolves
to the empty anonymous tenant and gets only public network context.
"""

import pytest

import app as app_module
from routes import dashboard_routes
from services import tenant as tenant_mod

app = app_module.app
REMOTE = {"REMOTE_ADDR": "203.0.113.5"}
# Behind a reverse proxy (Render) every visitor arrives on loopback.
PROXIED = {"REMOTE_ADDR": "127.0.0.1"}
PROXY_HEADERS = {"X-Forwarded-For": "198.51.100.7"}

PRIVATE_KEYS = ("btc_address", "address", "account", "worker", "lightning")


@pytest.fixture
def client(monkeypatch):
    # Auth enforced by an API key; no credential is sent by the tests.
    monkeypatch.setenv("API_KEY", "test-only-not-a-real-key")
    app.config["TESTING"] = True
    for key, value in (
        ("btc_address", "bc1q-operator-test-address"),
        ("address", "bc1q-operator-test-address"),
        ("account", {"balance": 123}),
        ("worker", {"hashrate": 9.99e12, "name": "op-rig"}),
        ("lightning", {"address": "operator@ln.test"}),
        ("axe_fleet", [{"device_id": "op-1", "hashrate_hs": 5e12, "status": "ONLINE"}]),
    ):
        monkeypatch.setitem(app_module.latest_snapshot, key, value)

    def fake_alerts(tenant_id, limit=12):
        return [{"id": 1, "message": "operator alert"}] if tenant_id == "default" else []

    monkeypatch.setattr(dashboard_routes, "_tenant_active_alerts", fake_alerts)
    return app.test_client()


@pytest.mark.parametrize(
    "environ,headers", ((REMOTE, {}), (PROXIED, PROXY_HEADERS)), ids=("remote", "proxied")
)
def test_anonymous_snapshot_is_public_only(client, environ, headers):
    resp = client.get("/api/snapshot", environ_overrides=environ, headers=headers)
    assert resp.status_code == 200
    body = resp.get_json()
    assert body.get("tenant_scope") == tenant_mod.ANONYMOUS_TENANT
    for key in PRIVATE_KEYS:
        assert key not in body, key
    assert body.get("alerts_recent") == []
    assert body.get("axe_fleet") == []
    raw = resp.get_data(as_text=True)
    assert "bc1q-operator-test-address" not in raw
    assert "operator@ln.test" not in raw


def test_anonymous_cannot_read_operator_only_history(client):
    resp = client.get("/api/history", environ_overrides=REMOTE)
    assert resp.status_code == 403


def test_local_operator_still_gets_full_snapshot(client):
    body = client.get("/api/snapshot", environ_overrides={"REMOTE_ADDR": "127.0.0.1"}).get_json()
    assert body.get("tenant_scope") in (None, "")
    assert body.get("btc_address") == "bc1q-operator-test-address"


# ── /api/ai/query: the LLM context follows the same boundary ───────────────
def _capture_ai_context(client, monkeypatch, **kwargs):
    seen = {}

    def fake_stream(query, snapshot):
        seen["snapshot"] = dict(snapshot)
        yield '{"type":"done"}'

    monkeypatch.setattr(app_module, "stream_response", fake_stream)
    monkeypatch.setitem(app_module.latest_snapshot, "ts", 1_700_000_000)
    monkeypatch.setattr(app_module, "_ai_rate_store", {})
    resp = client.post("/api/ai/query", json={"query": "status?"}, **kwargs)
    resp.get_data()  # drain the SSE generator
    return resp, seen.get("snapshot")


def test_named_tenant_ai_context_has_no_operator_data(monkeypatch):
    import uuid

    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("TENANT_API_KEYS", raising=False)
    monkeypatch.setitem(app_module.latest_snapshot, "btc_address", "bc1q-operator-test-address")
    monkeypatch.setitem(app_module.latest_snapshot, "worker", {"hashrate": 9.99e12})
    monkeypatch.setitem(
        app_module.latest_snapshot, "axe_fleet", [{"device_id": "op-1", "hashrate_hs": 5e12}]
    )
    app.config["TESTING"] = True
    c = app.test_client()
    user = f"ai{uuid.uuid4().hex[:10]}"
    tok = c.post("/api/auth/register", json={"username": user, "password": "probe-pass-123"}).get_json()
    resp, ctx = _capture_ai_context(
        c,
        monkeypatch,
        headers={"Authorization": f"Bearer {tok['access_token']}"},
        environ_overrides=REMOTE,
    )
    assert resp.status_code == 200, resp.get_data(as_text=True)
    assert ctx is not None
    for key in PRIVATE_KEYS + ("axe_fleet",):
        assert key not in ctx, key


def test_operator_ai_context_is_unchanged(monkeypatch):
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("TENANT_API_KEYS", raising=False)
    monkeypatch.setattr(tenant_mod, "registered_users_exist", lambda: False)
    monkeypatch.setitem(app_module.latest_snapshot, "btc_address", "bc1q-operator-test-address")
    app.config["TESTING"] = True
    resp, ctx = _capture_ai_context(
        app.test_client(), monkeypatch, environ_overrides={"REMOTE_ADDR": "127.0.0.1"}
    )
    assert resp.status_code == 200, resp.get_data(as_text=True)
    assert ctx.get("btc_address") == "bc1q-operator-test-address"
