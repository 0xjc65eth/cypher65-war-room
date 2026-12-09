"""Security: tenant isolation + auth on the endpoints the /v3 SPA reads.

The v3 Mission Control view polls ``/api/axe-fleet/health``,
``/api/axe-fleet/devices/<id>/chart-data``, ``/api/alerts`` and
``/api/snapshot`` (web/src/api/fleet.ts, useSnapshot.ts). These tests prove a
named account only sees its own devices, telemetry and alerts — including an
IDOR attempt on chart-data with another tenant's real device id that HAS
telemetry rows (a leak and an empty series must not look alike).

Hermetic: scratch DB per test, real DeviceRegistry, connector stubbed (no
network), Bearer tokens with ``sub=<tenant>``. Anonymous probes use a
non-localhost REMOTE_ADDR so the localhost=admin rule cannot mask the gate.
"""
import time

import pytest

from services import state as _shared_state
from services.auth import create_token

import app as _app_module

pytestmark = pytest.mark.usefixtures("no_market_network")

app = _app_module.app
REMOTE = {"REMOTE_ADDR": "203.0.113.5"}


@pytest.fixture(autouse=True)
def _isolated(monkeypatch, tmp_path):
    from axe_fleet import routes
    from axe_fleet.registry import DeviceRegistry
    from services.bootstrap import get_db, init_db

    monkeypatch.setenv("DB_PATH", str(tmp_path / "v3-sec.sqlite"))
    monkeypatch.setenv("SECRET_KEY", "v3-sec-secret-0123456789abcdef0123")
    monkeypatch.setenv("API_KEY", "v3-sec-test-key")
    monkeypatch.setitem(app.config, "TESTING", True)
    monkeypatch.setitem(app.config, "JWT_SECRET_KEY", "v3-sec-secret-0123456789abcdef0123")
    init_db()
    registry = DeviceRegistry(get_db)
    registry.ensure_tables()
    monkeypatch.setattr(_app_module, "_axe_registry", registry)
    monkeypatch.setattr(routes, "_registry", registry)
    monkeypatch.setattr("services.snapshot_enrichment._get_hashrate_market_offers", lambda snap: [])
    previous_cache = dict(_shared_state.axe_telemetry_cache)
    missing = object()
    previous_fleet = _app_module.latest_snapshot.pop("axe_fleet", missing)
    _shared_state.axe_telemetry_cache.clear()
    try:
        yield registry
    finally:
        _shared_state.axe_telemetry_cache.clear()
        _shared_state.axe_telemetry_cache.update(previous_cache)
        if previous_fleet is missing:
            _app_module.latest_snapshot.pop("axe_fleet", None)
        else:
            _app_module.latest_snapshot["axe_fleet"] = previous_fleet


@pytest.fixture
def no_connect(monkeypatch):
    import axe_fleet.registry as _reg

    class _Conn:
        def __init__(self, ip):
            self.ip = ip

        def fetch_info(self):
            return {"ASICModel": "Synthetic", "macAddr": "02:00:00:00:%02x:01" % int(self.ip.split(".")[-1])}

        def detect_capabilities(self):
            return {"telemetry": True}

    monkeypatch.setattr(_reg, "AxeOSConnector", _Conn)


@pytest.fixture
def client():
    with app.test_client() as c:
        yield c


def _bearer(tenant_id: str, role: str | None = None) -> dict:
    with app.app_context():
        extra = {"role": role} if role else None
        token = create_token(subject=tenant_id, extra_claims=extra) if extra else create_token(subject=tenant_id)
    return {"Authorization": f"Bearer {token}"}


def _seed_two_tenants(registry):
    da = registry.add_device("10.0.0.1", "ALPHA-SECRET-MINER", tenant_id="tenantA")
    db = registry.add_device("10.0.0.2", "BRAVO-MINER", tenant_id="tenantB")
    now = int(time.time())
    for i in range(3):
        registry.save_telemetry(
            da["id"],
            {"ts": now - i * 30, "hashrate_hs": 777_000_000_000 + i, "temperature": 55.5,
             "power_watts": 15.0},
            tenant_id="tenantA",
        )
    registry.save_telemetry(
        db["id"], {"ts": now, "hashrate_hs": 1_000_000_000, "temperature": 40.0},
        tenant_id="tenantB",
    )
    return da, db


def _insert_alert(tenant_id: str, message: str):
    from services.bootstrap import get_db

    conn = get_db()
    conn.execute(
        "INSERT INTO alerts (ts, severity, category, message, device_id, tenant_id, active) "
        "VALUES (?, 'critical', 'fleet', ?, '', ?, 1)",
        (int(time.time()), message, tenant_id),
    )
    conn.commit()
    conn.close()


# ── chart-data IDOR ──────────────────────────────────────────────────────


class TestChartDataIdor:
    def test_owner_reads_own_series(self, client, no_connect, _isolated):
        da, _ = _seed_two_tenants(_isolated)
        r = client.get(f"/api/axe-fleet/devices/{da['id']}/chart-data", headers=_bearer("tenantA"))
        assert r.status_code == 200
        body = r.get_json()
        assert body["count"] == 3  # proves the rows exist, so the IDOR probe is meaningful

    def test_other_tenant_gets_404_and_no_data(self, client, no_connect, _isolated):
        da, _ = _seed_two_tenants(_isolated)
        r = client.get(f"/api/axe-fleet/devices/{da['id']}/chart-data", headers=_bearer("tenantB"))
        assert r.status_code == 404
        assert b"ALPHA-SECRET-MINER" not in r.data
        assert b"777000000000" not in r.data

    def test_other_tenant_device_detail_telemetry_history_health_404(self, client, no_connect, _isolated):
        da, _ = _seed_two_tenants(_isolated)
        for suffix in ("", "/telemetry", "/history", "/health"):
            r = client.get(f"/api/axe-fleet/devices/{da['id']}{suffix}", headers=_bearer("tenantB"))
            assert r.status_code == 404, suffix
            assert b"ALPHA-SECRET-MINER" not in r.data, suffix

    def test_anonymous_remote_chart_data_denied(self, client, no_connect, _isolated):
        da, _ = _seed_two_tenants(_isolated)
        r = client.get(f"/api/axe-fleet/devices/{da['id']}/chart-data", environ_overrides=REMOTE)
        assert r.status_code in (401, 403)
        assert b"777000000000" not in r.data

    def test_forged_token_is_not_a_tenant(self, client, no_connect, _isolated):
        da, _ = _seed_two_tenants(_isolated)
        import jwt

        bad = jwt.encode({"sub": "tenantA", "type": "access", "exp": int(time.time()) + 600},
                         "wrong-secret-0123456789abcdef0123", algorithm="HS256")
        r = client.get(f"/api/axe-fleet/devices/{da['id']}/chart-data",
                       headers={"Authorization": f"Bearer {bad}"}, environ_overrides=REMOTE)
        assert r.status_code in (401, 403, 404)
        assert b"777000000000" not in r.data


# ── fleet health ─────────────────────────────────────────────────────────


class TestFleetHealthScope:
    def test_health_lists_only_own_devices(self, client, no_connect, _isolated):
        _seed_two_tenants(_isolated)
        r = client.get("/api/axe-fleet/health", headers=_bearer("tenantB"))
        assert r.status_code == 200
        names = {d.get("name") for d in r.get_json()["device_health"]}
        assert "BRAVO-MINER" in names
        assert "ALPHA-SECRET-MINER" not in names
        assert b"777000000000" not in r.data

    def test_anonymous_remote_health_denied(self, client, no_connect, _isolated):
        _seed_two_tenants(_isolated)
        r = client.get("/api/axe-fleet/health", environ_overrides=REMOTE)
        assert r.status_code in (401, 403)


# ── alerts + snapshot ────────────────────────────────────────────────────


class TestAlertsAndSnapshotScope:
    def test_alerts_only_own_tenant(self, client):
        _insert_alert("tenantA", "ALPHA-ALERT-SECRET")
        _insert_alert("tenantB", "BRAVO-ALERT")
        r = client.get("/api/alerts?limit=20", headers=_bearer("tenantB"))
        assert r.status_code == 200
        msgs = {a["message"] for a in r.get_json()["alerts"]}
        assert msgs == {"BRAVO-ALERT"}

    def test_snapshot_alerts_recent_only_own_tenant(self, client, no_connect, _isolated):
        _insert_alert("tenantA", "ALPHA-ALERT-SECRET")
        _insert_alert("tenantB", "BRAVO-ALERT")
        da, db = _seed_two_tenants(_isolated)
        _app_module.latest_snapshot["axe_fleet"] = [
            {"device_id": da["id"], "hashrate_hs": 777_000_000_000},
            {"device_id": db["id"], "hashrate_hs": 1},
        ]
        r = client.get("/api/snapshot", headers=_bearer("tenantB"))
        assert r.status_code == 200
        body = r.get_json()
        assert [a["message"] for a in body.get("alerts_recent", [])] == ["BRAVO-ALERT"]
        assert {t["device_id"] for t in body.get("axe_fleet", [])} == {db["id"]}
        assert b"ALPHA-ALERT-SECRET" not in r.data
        assert b"777000000000" not in r.data
