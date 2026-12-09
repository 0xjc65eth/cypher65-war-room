"""/api/axe-fleet/health topology fields for the v3 3D fleet view.

agent_managed, per-device pool detection and the extra measured telemetry
must reflect only what the device row/telemetry carry: absent stays null.
"""

from unittest.mock import MagicMock, patch

import pytest

from app import app
from axe_fleet.routes import _device_pool_detection

pytestmark = pytest.mark.usefixtures("no_market_network")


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


# ── Red-team finding 6: junk pool hosts never become a pool node ──────────


@pytest.mark.parametrize(
    "value",
    [
        "0",
        "123",
        "stratum+tcp://0:3333",
        "\x07\x1b[31m",
        "<img src=x onerror=alert(1)>",
        "stratum+tcp://<script>:3333",
        "a" * 100_000,
        "-lead.example",
        "trail-.example",
        "under_score.example",
        "x" * 64 + ".example",
    ],
)
def test_junk_pool_host_is_rejected(value):
    assert _device_pool_detection(value) is None


@pytest.mark.parametrize(
    "value,host",
    [
        ("stratum+tcp://192.168.1.20:3333", "192.168.1.20"),
        ("stratum+tcp://[2001:db8::1]:3333", "2001:db8::1"),
        ("mynode", "mynode"),
        ("stratum+tcp://pool.example.com:3333", "pool.example.com"),
    ],
)
def test_hostname_or_ip_pool_is_accepted(value, host):
    det = _device_pool_detection(value)
    assert det is not None
    assert det["host"].strip("[]") == host


def test_control_chars_are_stripped_and_label_capped():
    long_host = ".".join(["a" * 60] * 3) + ".example"
    det = _device_pool_detection("stratum+tcp://" + long_host + ":3333")
    assert det is not None
    assert len(det["label"]) <= 64
    det = _device_pool_detection("stratum+tcp://po\x00ol.exa\x1fmple.com:3333")
    assert det["host"] == "pool.example.com"
    assert all(ord(c) >= 32 for c in det["label"])


# ── Red-team finding 5: stale WARNING sample is not live hashrate ─────────


def test_stale_warning_device_keeps_bucket_but_not_live_hashrate(client):
    tel = {"hashrate_hs": 2_000_000_000_000, "ts": 1_000_000_000}
    data, _ = _get_health(
        client, [_device(status="WARNING", last_seen=1_000_000_000, telemetry=tel)]
    )
    entry = data["device_health"][0]
    assert entry["status"] == "WARNING"
    assert data["fleet_stats"]["warning"] == 1
    assert "device_warning" in entry["issues"]
    assert "telemetry_stale" in entry["issues"]
    assert data["fleet_stats"]["total_hashrate_hs"] == 0
    assert entry["telemetry"]["hashrate_hs"] == 0
    assert entry["telemetry"]["last_known_hashrate_hs"] == 2_000_000_000_000


def test_fresh_warning_device_still_counts(client):
    import time as _time

    now = int(_time.time())
    tel = {"hashrate_hs": 2_000_000_000_000, "ts": now}
    data, _ = _get_health(
        client, [_device(status="WARNING", last_seen=now, telemetry=tel)]
    )
    entry = data["device_health"][0]
    assert data["fleet_stats"]["total_hashrate_hs"] == 2_000_000_000_000
    assert "telemetry_stale" not in entry["issues"]
