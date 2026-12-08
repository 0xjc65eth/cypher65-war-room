"""Tenant scope of /api/chart-data, /api/block-hunt and the autopilot rules.

A named tenant must never read the operator's proximity rows, share timeline,
pool series or worker stats, and rules accept only known autopilot commands.
"""
import time

import pytest

import app as app_module
from services.auth import create_token

app = app_module.app


@pytest.fixture
def client():
    app.config["TESTING"] = True
    saved = app.config.get("JWT_SECRET_KEY")
    app.config["JWT_SECRET_KEY"] = "tenant-chart-secret-0123456789abcdef"
    with app.test_client() as c:
        yield c
    if saved is not None:
        app.config["JWT_SECRET_KEY"] = saved
    else:
        app.config.pop("JWT_SECRET_KEY", None)


def _bearer(tenant_id):
    with app.app_context():
        return {"Authorization": f"Bearer {create_token(subject=tenant_id)}"}


@pytest.fixture
def proximity_rows():
    now = int(time.time())
    rows = [("acme", 7.77e12), ("default", 5.55e12)]
    conn = app_module.get_db()
    for i, (tid, hr) in enumerate(rows):
        conn.execute(
            "INSERT INTO proximity_history(ts, tenant_id, worker_hashrate, best_diff, network_difficulty)"
            " VALUES (?, ?, ?, ?, ?)",
            (now - 30 + i, tid, hr, 10.0 + i, 1.0e14),
        )
    conn.commit()
    conn.close()
    yield
    conn = app_module.get_db()
    conn.execute("DELETE FROM proximity_history WHERE worker_hashrate IN (7.77e12, 5.55e12)")
    conn.commit()
    conn.close()


def _series(resp):
    return resp.get_json()["datasets"][0]["data"]


class TestChartDataScope:
    def test_named_tenant_reads_only_its_rows(self, client, proximity_rows):
        acme = _series(client.get("/api/chart-data?chart=hashrate&range=1h", headers=_bearer("acme")))
        brave = _series(client.get("/api/chart-data?chart=hashrate&range=1h", headers=_bearer("brave")))
        assert acme == [7.77e12]
        assert 5.55e12 not in brave and 7.77e12 not in brave

    def test_operator_reads_only_default_rows(self, client, proximity_rows):
        data = _series(client.get("/api/chart-data?chart=hashrate&range=1h"))
        assert 5.55e12 in data and 7.77e12 not in data

    @pytest.mark.parametrize("chart", ("pool", "cum_p", "share_dist"))
    def test_operator_only_charts_are_403_for_named_tenants(self, client, chart):
        resp = client.get(f"/api/chart-data?chart={chart}&range=1h", headers=_bearer("acme"))
        assert resp.status_code == 403
        assert resp.get_json()["code"] == "OPERATOR_SCOPED_DATA"

    def test_named_tenant_gets_no_operator_events_or_fallback(self, client, monkeypatch):
        monkeypatch.setitem(app_module.latest_snapshot, "worker", {"hashrate": 9.99e12})
        body = client.get("/api/chart-data?chart=hashrate&range=1h", headers=_bearer("brave")).get_json()
        assert body["labels"] == [] and _series_from(body) == []
        assert not body.get("events")


def _series_from(body):
    return body["datasets"][0]["data"]


class TestBlockHuntScope:
    def test_named_tenant_never_sees_operator_worker(self, client, monkeypatch):
        monkeypatch.setitem(
            app_module.latest_snapshot, "worker", {"hashrate": 9.99e12, "bestDifficulty": 123456}
        )
        body = client.get("/api/block-hunt", headers=_bearer("brave")).get_json()
        assert "9990000000000" not in str(body).replace(".0", "")
        assert (body.get("user") or {}).get("hashrate") in (0, 0.0, None)


class TestRuleCommandAllowlist:
    RULE = {
        "name": "acme-allowlist",
        "target_device_id": "dev-a",
        "condition_metric": "temperature",
        "condition_operator": ">",
        "condition_value": 70,
    }

    def test_unknown_command_is_400(self, client):
        resp = client.post(
            "/api/automation-rules",
            headers=_bearer("acme"),
            json={**self.RULE, "action_command": "rm -rf"},
        )
        assert resp.status_code == 400
        assert "invalid action_command" in resp.get_json()["error"]

    def test_unknown_command_on_update_is_400(self, client):
        created = client.post(
            "/api/automation-rules",
            headers=_bearer("acme"),
            json={**self.RULE, "action_command": "restart"},
        )
        rule_id = created.get_json()["id"]
        try:
            resp = client.put(
                f"/api/automation-rules/{rule_id}",
                headers=_bearer("acme"),
                json={"action_command": "format"},
            )
            assert resp.status_code == 400
        finally:
            client.delete(f"/api/automation-rules/{rule_id}", headers=_bearer("acme"))
