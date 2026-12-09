"""/api/axe-fleet/health topology fields for the v3 3D fleet view.

agent_managed, per-device pool detection and the extra measured telemetry
must reflect only what the device row/telemetry carry: absent stays null.
"""

from unittest.mock import MagicMock, patch

import pytest

from app import app
from axe_fleet.routes import _device_pool_detection


@pytest.fixture
def client():
    app.config["TESTING"] = True
    with app.test_client() as flask_client:
        yield flask_client


def _get_health(client, devices):
    registry = MagicMock()
    registry.list_devices.return_value = devices
    with patch("axe_fleet.routes._registry", registry), patch(
        "axe_fleet.routes._probe_miner_latency_ms", return_value=None
    ):
        response = client.get("/api/axe-fleet/health")
    assert response.status_code == 200
    return response.get_json(), registry


def _device(**overrides):
    device = {
        "id": "d1",
        "name": "Bitaxe 1",
        "model": "Gamma",
        "ip_address": "192.168.1.50",
        "last_seen": 1_700_000_000,
        "status": "OFFLINE",
        "capabilities": {},
    }
    device.update(overrides)
    return device


def test_agent_managed_and_pool_from_real_telemetry(client):
    tel = {
        "hashrate_hs": 1_000_000_000_000,
        "ts": 1_700_000_000,
        "pool_url": "stratum+tcp://public-pool.io:21496",
        "pool_user": "bc1qexample.worker1",
        "expected_hashrate": 1_100_000_000_000,
        "best_session_diff": "12.3M",
        "voltage_actual_mv": 1180,
        "current_ma": 14500,
    }
    data, registry = _get_health(client, [_device(agent_managed=1, telemetry=tel)])
    entry = data["device_health"][0]
    assert entry["agent_managed"] is True
    assert entry["pool"] == {
        "provider_id": "public_pool",
        "label": "Public Pool",
        "kind": "solo",
        "chain": "btc",
        "host": "public-pool.io",
        "has_stats_api": True,
    }
    t = entry["telemetry"]
    assert t["expected_hashrate"] == 1_100_000_000_000
    assert t["best_session_diff"] == "12.3M"
    assert t["voltage_actual_mv"] == 1180
    assert t["current_ma"] == 14500
    # Tenant scoping unchanged: the registry read stays tenant-filtered.
    registry.list_devices.assert_called_once_with(
        tenant_id="default", with_telemetry=True
    )


def test_absent_values_stay_null(client):
    data, _ = _get_health(client, [_device()])
    entry = data["device_health"][0]
    assert entry["agent_managed"] is False
    assert entry["pool"] is None
    t = entry["telemetry"]
    for key in ("expected_hashrate", "best_session_diff", "voltage_actual_mv", "current_ma"):
        assert t[key] is None


def test_unknown_pool_reports_raw_host_not_a_provider():
    det = _device_pool_detection("stratum+tcp://my-own-node.lan:3333")
    assert det["provider_id"] == "unknown"
    assert det["host"] == "my-own-node.lan"
    assert det["kind"] is None


@pytest.mark.parametrize("value", [None, "", "   ", "stratum+tcp://", 42])
def test_missing_or_hostless_pool_is_none(value):
    assert _device_pool_detection(value) is None
