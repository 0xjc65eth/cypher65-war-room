"""Security (RED): alerts + automation-rules require a role, not just a tenant.

Before this fix ``/api/alerts``, ``/alerts/history``, ``/alerts/acknowledge``,
``/automation-rules`` (GET/POST/PUT/DELETE) and ``/automation-executions`` had
only ``@require_tenant``. With auth configured, an anonymous REMOTE caller
resolved to the operator's ``default`` tenant and could read its alerts,
acknowledge (= deactivate/hide) them, and create automation rules — standing
device commands the armed Auto-Pilot executes.
"""
import time

import pytest

from services.auth import create_token

import app as _app_module

app = _app_module.app
REMOTE = {"REMOTE_ADDR": "203.0.113.9"}

RULE = {
    "name": "evil", "target_device_id": "dev1", "condition_metric": "temperature",
    "condition_operator": ">", "condition_value": 1, "action_command": "restart",
}


@pytest.fixture(autouse=True)
def _scratch(monkeypatch, tmp_path):
    from services.bootstrap import init_db

    monkeypatch.setenv("DB_PATH", str(tmp_path / "alerts-auth.sqlite"))
    monkeypatch.setenv("SECRET_KEY", "alerts-auth-secret-0123456789abcdef")
    monkeypatch.setenv("API_KEY", "alerts-auth-key")
    monkeypatch.setitem(app.config, "TESTING", True)
    monkeypatch.setitem(app.config, "JWT_SECRET_KEY", "alerts-auth-secret-0123456789abcdef")
    init_db()
    from services.bootstrap import get_db

    conn = get_db()
    conn.execute(
        "INSERT INTO alerts (ts, severity, category, message, device_id, tenant_id, active) "
        "VALUES (?, 'critical', 'fleet', 'OPERATOR-ALERT', '', 'default', 1)",
        (int(time.time()),),
    )
    conn.commit()
    conn.close()


@pytest.fixture
def client():
    with app.test_client() as c:
        yield c


def _hdr(role=None, sub="default"):
    with app.app_context():
        tok = create_token(subject=sub, extra_claims={"role": role}) if role else create_token(subject=sub)
    return {"Authorization": f"Bearer {tok}"}


def _active_operator_alerts():
    from services.bootstrap import get_db

    conn = get_db()
    n = conn.execute("SELECT COUNT(*) FROM alerts WHERE tenant_id='default' AND active=1").fetchone()[0]
    conn.close()
    return n


@pytest.mark.parametrize("path", [
    "/api/alerts", "/api/alerts/history", "/api/automation-rules", "/api/automation-executions",
])
def test_anonymous_remote_reads_denied(client, path):
    r = client.get(path, environ_overrides=REMOTE)
    assert r.status_code == 403
    assert b"OPERATOR-ALERT" not in r.data


def test_anonymous_remote_cannot_acknowledge(client):
    r = client.post("/api/alerts/acknowledge", json={"id": 1}, environ_overrides=REMOTE)
    assert r.status_code == 403
    assert _active_operator_alerts() == 1


def test_viewer_cannot_acknowledge_member_can(client):
    r = client.post("/api/alerts/acknowledge", json={"id": 1}, headers=_hdr("viewer"), environ_overrides=REMOTE)
    assert r.status_code == 403
    assert _active_operator_alerts() == 1
    r = client.post("/api/alerts/acknowledge", json={"id": 1}, headers=_hdr("member"), environ_overrides=REMOTE)
    assert r.status_code == 200
    assert _active_operator_alerts() == 0


def test_anonymous_and_member_cannot_write_rules(client):
    # Anonymous is stopped by the mutation-principal gate (401) before RBAC;
    # a logged-in viewer/member reaches RBAC and gets 403 (rule writes = admin).
    for hdr, expected in (({}, 401), (_hdr("viewer"), 403), (_hdr("member"), 403)):
        r = client.post("/api/automation-rules", json=RULE, headers=hdr, environ_overrides=REMOTE)
        assert r.status_code == expected
        for method in (client.put, client.delete):
            r = method("/api/automation-rules/1", json={"name": "x"}, headers=hdr, environ_overrides=REMOTE)
            assert r.status_code == expected


def test_admin_can_write_rules_viewer_can_read(client):
    r = client.post("/api/automation-rules", json=RULE, headers=_hdr("admin"), environ_overrides=REMOTE)
    assert r.status_code in (200, 201)
    r = client.get("/api/automation-rules", headers=_hdr("viewer"), environ_overrides=REMOTE)
    assert r.status_code == 200
    assert [x["name"] for x in r.get_json()["rules"]] == ["evil"]


def test_viewer_reads_own_alerts(client):
    r = client.get("/api/alerts", headers=_hdr("viewer"), environ_overrides=REMOTE)
    assert r.status_code == 200
    assert [a["message"] for a in r.get_json()["alerts"]] == ["OPERATOR-ALERT"]


@pytest.mark.parametrize("path", ["/api/alerts?limit=abc", "/api/alerts/history?limit=1e9x"])
def test_non_integer_limit_is_400_not_500(client, path):
    assert client.get(path, headers=_hdr("viewer")).status_code == 400


def test_negative_limit_is_clamped(client):
    r = client.get("/api/alerts?limit=-1", headers=_hdr("viewer"))
    assert r.status_code == 200
    assert len(r.get_json()["alerts"]) == 1


def test_open_mode_unaffected(client, monkeypatch):
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("TENANT_API_KEYS", raising=False)
    assert client.get("/api/alerts", environ_overrides=REMOTE).status_code == 200
