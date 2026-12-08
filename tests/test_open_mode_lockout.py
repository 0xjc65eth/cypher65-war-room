"""Open mode ends once accounts exist: a remote visitor without login is not
the operator. Loopback keeps the operator (local shell)."""
import uuid

import pytest

import app as app_module
from services import tenant as tenant_mod

app = app_module.app
REMOTE = {"REMOTE_ADDR": "203.0.113.5"}
LOOPBACK = {"REMOTE_ADDR": "127.0.0.1"}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("TENANT_API_KEYS", raising=False)
    app.config["TESTING"] = True
    c = app.test_client()
    user = f"lock{uuid.uuid4().hex[:10]}"
    r = c.post("/api/auth/register", json={"username": user, "password": "probe-pass-123"})
    assert r.status_code in (200, 201)
    return c


def test_remote_anonymous_is_refused_on_role_guarded_reads(client):
    for path in ("/api/best-diff-history", "/api/settings", "/api/chart-data?chart=hashrate", "/api/block-hunt"):
        resp = client.get(path, environ_overrides=REMOTE)
        assert resp.status_code == 403, path
        assert resp.get_json()["role"] == "anonymous"


def test_remote_anonymous_snapshot_has_no_operator_data(client, monkeypatch):
    monkeypatch.setitem(app_module.latest_snapshot, "worker", {"hashrate": 9.99e12})
    body = client.get("/api/snapshot", environ_overrides=REMOTE).get_json()
    assert body.get("tenant_scope") == tenant_mod.ANONYMOUS_TENANT
    assert "worker" not in body


def test_remote_anonymous_rules_are_empty_and_writes_refused(client):
    assert client.get("/api/automation-rules", environ_overrides=REMOTE).status_code == 403
    assert client.post("/api/automation/arm", json={"armed": True}, headers={}, environ_overrides=REMOTE).status_code == 401


def test_loopback_operator_keeps_access(client):
    assert client.get("/api/best-diff-history", environ_overrides=LOOPBACK).status_code == 200
    body = client.get("/api/snapshot", environ_overrides=LOOPBACK).get_json()
    assert body.get("tenant_scope") in (None, "")


def test_open_mode_without_accounts_is_unchanged(client, monkeypatch):
    monkeypatch.setattr(tenant_mod, "registered_users_exist", lambda: False)
    assert client.get("/api/best-diff-history", environ_overrides=REMOTE).status_code == 200


def test_logged_in_user_still_reads_its_own_data(client):
    user = f"own{uuid.uuid4().hex[:10]}"
    tok = client.post("/api/auth/register", json={"username": user, "password": "probe-pass-123"}).get_json()
    resp = client.get(
        "/api/best-diff-history",
        headers={"Authorization": f"Bearer {tok['access_token']}"},
        environ_overrides=REMOTE,
    )
    assert resp.status_code == 200


# ── Render: the edge proxy reaches the app as loopback ─────────────────────
PROXIED = {"X-Forwarded-For": "203.0.113.9"}


def test_proxied_loopback_is_not_the_operator(client):
    resp = client.get("/api/best-diff-history", headers=PROXIED, environ_overrides=LOOPBACK)
    assert resp.status_code == 403
    body = client.get("/api/snapshot", headers=PROXIED, environ_overrides=LOOPBACK).get_json()
    assert body.get("tenant_scope") == tenant_mod.ANONYMOUS_TENANT


def test_cloud_deploy_never_trusts_loopback_even_without_accounts(client, monkeypatch):
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setattr(tenant_mod, "registered_users_exist", lambda: False)
    assert client.get("/api/best-diff-history", environ_overrides=LOOPBACK).status_code == 403
    assert client.get("/api/settings", environ_overrides=LOOPBACK).status_code == 403


def test_cloud_logged_in_user_keeps_its_own_data(client, monkeypatch):
    monkeypatch.setenv("RENDER", "true")
    user = f"cld{uuid.uuid4().hex[:10]}"
    tok = client.post("/api/auth/register", json={"username": user, "password": "probe-pass-123"}).get_json()
    resp = client.get(
        "/api/best-diff-history",
        headers={"Authorization": f"Bearer {tok['access_token']}", **PROXIED},
        environ_overrides=LOOPBACK,
    )
    assert resp.status_code == 200


def test_device_control_refuses_proxied_loopback(client, monkeypatch):
    monkeypatch.setattr(tenant_mod, "registered_users_exist", lambda: False)
    from axe_fleet import routes as fleet_routes

    calls = []
    guarded = fleet_routes._require_local_or_session(lambda: calls.append(1) or ("ok", 200))
    with app.test_request_context("/x", headers=PROXIED, environ_base=LOOPBACK):
        resp = guarded()
    assert not calls
    status = resp[1] if isinstance(resp, tuple) else resp.status_code
    assert status in (401, 403)
    with app.test_request_context("/x", environ_base=LOOPBACK):
        guarded()
    assert calls == [1]


def test_remote_user_can_log_in_once_accounts_exist(client):
    user = f"lgn{uuid.uuid4().hex[:10]}"
    client.post("/api/auth/register", json={"username": user, "password": "probe-pass-123"})
    for env, headers in ((REMOTE, {}), (LOOPBACK, PROXIED)):
        resp = client.post(
            "/api/auth/login", json={"username": user, "password": "probe-pass-123"}, headers=headers, environ_overrides=env
        )
        assert resp.status_code == 200, (env, headers)


def test_cloud_paywall_answers_before_operator_scope(client, monkeypatch):
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("PRO_KEYS_DB", "1")
    assert client.get("/api/proximity", headers=PROXIED, environ_overrides=LOOPBACK).status_code == 402
