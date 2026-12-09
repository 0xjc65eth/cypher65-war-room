"""Fleet summary must agree with the per-device health and carry energy totals."""

import time
from unittest.mock import MagicMock

import pytest

import app as _app_module
import axe_fleet.routes as routes
from axe_fleet.models import derived_efficiency_jth

app = _app_module.app


def _device(did, model, hs, watts, temp, status="ONLINE", expected=None, typ="bitaxe"):
    tel = {"hashrate_hs": hs, "power_watts": watts, "temperature": temp, "ts": int(time.time())}
    if expected:
        tel["expected_hashrate"] = expected
    return {
        "id": did, "name": did, "model": model, "type": typ, "status": status,
        "ip_address": "10.0.0.1", "agent_managed": 1, "tenant_id": "default",
        "capabilities": "[]", "telemetry": tel,
    }


@pytest.fixture
def client(monkeypatch):
    reg = MagicMock()
    reg.list_devices.return_value = [
        _device("a", "Gamma 601", 1_200_000_000_000, 18.0, 58.0, expected=1_200_000_000_000),
        _device("b", "Gamma 601", 1_000_000_000_000, 17.0, 72.0, expected=1_200_000_000_000),
        _device("c", "Gamma 601", 1_100_000_000_000, None, 60.0),  # no power sensor
        _device("d", "Gamma 601", 1_100_000_000_000, 20.0, 60.0, status="OFFLINE"),
    ]
    reg.get_telemetry_quarantines.return_value = {}
    monkeypatch.setattr(routes, "_registry", reg)
    app.config["TESTING"] = True
    with app.test_client() as c:
        yield c


def test_derived_efficiency():
    assert derived_efficiency_jth({"power_watts": 18.0, "hashrate_hs": 1.2e12}) == (15.0, True)
    assert derived_efficiency_jth({"efficiency_jth": 14.2, "power_watts": 18.0, "hashrate_hs": 1.2e12}) == (14.2, False)
    assert derived_efficiency_jth({"power_watts": None, "hashrate_hs": 1.2e12}) == (None, False)
    assert derived_efficiency_jth({"power_watts": 18.0, "hashrate_hs": 0}) == (None, False)


def test_summary_health_is_scored_not_unknown(client):
    body = client.get("/api/axe-fleet/summary").get_json()
    labels = {d["id"]: d["_health"] for d in body["devices"]}
    assert labels["a"]["label"] != "unknown"
    assert labels["a"]["score"] >= 70
    assert "high_temperature" in labels["b"]["issues"]
    assert "device_offline" in labels["d"]["issues"]


def test_summary_energy_totals_only_count_reachable_reporting_devices(client):
    body = client.get("/api/axe-fleet/summary").get_json()
    assert body["total_power_watts"] == 35.0
    assert body["power_reporting_devices"] == 2
    # efficiency over the devices that report BOTH power and hashrate
    assert body["fleet_efficiency_jth"] == pytest.approx(35.0 / 2.2, rel=1e-3)
    assert body["fleet_efficiency_calc"] is True
    a = next(d for d in body["devices"] if d["id"] == "a")
    assert a["_telemetry"]["efficiency_jth"] == 15.0
    assert a["_telemetry"]["efficiency_calc"] is True
    c = next(d for d in body["devices"] if d["id"] == "c")
    assert c["_telemetry"]["efficiency_jth"] is None


def test_summary_with_no_power_reports_none_not_zero(monkeypatch, client):
    routes._registry.list_devices.return_value = [
        _device("c", "Gamma 601", 1_100_000_000_000, None, 60.0)
    ]
    body = client.get("/api/axe-fleet/summary").get_json()
    assert body["total_power_watts"] is None
    assert body["fleet_efficiency_jth"] is None
    assert body["power_reporting_devices"] == 0


def test_chart_series_derives_efficiency_and_keeps_missing_counters_none(tmp_path):
    import sqlite3
    from axe_fleet.registry import DeviceRegistry

    db = tmp_path / "r.sqlite"

    def get_db():
        conn = sqlite3.connect(db)
        conn.row_factory = sqlite3.Row
        return conn

    reg = DeviceRegistry(get_db)
    reg.get_recent_telemetry = lambda device_id, limit=120, tenant_id="": [
        {"ts": 2, "payload": {"hashrate_hs": 1.2e12, "power_watts": 18.0}},
        {"ts": 1, "payload": {"hashrate_hs": 1.0e12, "efficiency_jth": 16.5, "shares_accepted": 5}},
    ]
    series = reg.get_telemetry_chart_data("x")
    assert series["efficiency_jth"] == [16.5, 15.0]
    assert series["shares_accepted"] == [5, None]
    assert series["hw_error_pct"] == [None, None]


def test_health_endpoint_carries_issues_attention_and_calc_efficiency(client):
    routes._registry.list_devices.return_value = [
        _device("a", "Gamma 601", 1_200_000_000_000, 18.0, 58.0, expected=1_200_000_000_000),
        _device("hot", "NerdQAxe+", 2_400_000_000_000, 58.0, 82.0),
        _device("slow", "Antminer S19j Pro", 60_000_000_000_000, 3000.0, 68.0,
                expected=100_000_000_000_000, typ="cgminer"),
        _device("off", "Gamma 601", 1_100_000_000_000, 20.0, 90.0, status="OFFLINE"),
    ]
    body = client.get("/api/axe-fleet/health").get_json()
    by_id = {d["id"]: d for d in body["device_health"]}
    assert by_id["a"]["issues"] == []
    assert "high_temperature" in by_id["hot"]["issues"]
    assert "low_hashrate" in by_id["slow"]["issues"]
    assert "device_offline" in by_id["off"]["issues"]
    # Offline machines are counted as offline, not again as attention.
    assert body["fleet_stats"]["attention"] == 2
    assert by_id["a"]["telemetry"]["efficiency_jth"] == 15.0
    assert by_id["a"]["telemetry"]["efficiency_calc"] is True
