"""Fleet health reads ASIC temperature aliases; removing a device resolves its fleet alerts."""

import sqlite3

import pytest

from axe_fleet.registry import DeviceRegistry
from axe_fleet.routes import _device_issues


@pytest.mark.parametrize("key", ["temp_asic", "chip_temp"])
def test_device_issues_reads_temperature_aliases(key):
    issues = _device_issues({"type": "bitaxe"}, "ONLINE", {key: 99.0})
    assert "high_temperature" in issues


def test_device_issues_ignores_cool_alias():
    issues = _device_issues({"type": "bitaxe"}, "ONLINE", {"temp_asic": 40.0})
    assert "high_temperature" not in issues


@pytest.fixture
def registry(tmp_path):
    db = tmp_path / "fleet.sqlite"

    def connect():
        conn = sqlite3.connect(db, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    reg = DeviceRegistry(connect)
    reg.ensure_tables()
    conn = connect()
    conn.execute(
        "CREATE TABLE alerts (id INTEGER PRIMARY KEY, ts INTEGER, category TEXT, "
        "device_id TEXT, alert_type TEXT, active INTEGER DEFAULT 1, tenant_id TEXT)"
    )
    conn.commit()
    conn.close()
    return reg, connect


def _active(connect, device_id):
    conn = connect()
    rows = conn.execute(
        "SELECT tenant_id, alert_type FROM alerts WHERE active=1 AND device_id=?",
        (device_id,),
    ).fetchall()
    conn.close()
    return sorted(tuple(r) for r in rows)


def test_remove_device_resolves_only_its_fleet_alerts(registry):
    reg, connect = registry
    dev = reg.upsert_agent_device(
        "192.0.2.10", tenant_id="acme", info={"mac": "02:11:22:33:44:55"}
    )
    did = dev["id"]
    conn = connect()
    conn.executemany(
        "INSERT INTO alerts (ts, category, device_id, alert_type, tenant_id) VALUES (1, 'temp', ?, ?, ?)",
        [(did, "fleet", "acme"), (did, "threshold", "acme"), (did, "fleet", "other")],
    )
    conn.commit()
    conn.close()

    assert reg.remove_device(did, tenant_id="acme")
    assert _active(connect, did) == [("acme", "threshold"), ("other", "fleet")]


def test_remove_device_without_alerts_table(registry):
    reg, connect = registry
    conn = connect()
    conn.execute("DROP TABLE alerts")
    conn.commit()
    conn.close()
    dev = reg.upsert_agent_device("192.0.2.11", info={"mac": "02:11:22:33:44:66"})
    assert reg.remove_device(dev["id"])
