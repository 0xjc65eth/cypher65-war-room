"""Fase 0.4 — the auto-pilot fallback reads the fleet registry."""

import json
import sqlite3

from axe_fleet.registry import DeviceRegistry as FleetDeviceRegistry
from core.registry.device_registry import DeviceRegistry as CoreDeviceRegistry
from services.db import get_db
from services import snapshot_enrichment


def test_preview_adapter_skips_rows_without_an_id():
    devices = snapshot_enrichment._preview_devices_from_fleet(
        [
            None,
            {},
            {"id": "  "},
            {"id": "ok", "name": "Garage", "status": "ONLINE", "telemetry": "nope"},
        ]
    )
    assert [device.id for device in devices] == ["ok"]
    assert devices[0].current_telemetry == {}
    assert snapshot_enrichment._preview_devices_from_fleet(None) == []


def test_fallback_reads_fleet_registry_not_core_devices(tmp_path, monkeypatch):
    db_path = tmp_path / "war.sqlite"
    monkeypatch.setenv("DB_PATH", str(db_path))
    CoreDeviceRegistry(str(db_path))
    now = "2020-01-01T00:00:00+00:00"
    conn = sqlite3.connect(db_path)
    conn.execute(
        """INSERT INTO devices
        (id, name, model, firmware, ip, hostname, mac, status, last_seen,
         metadata, created_at, updated_at, tenant_id)
        VALUES ('core-1', 'Core', '', '', '', '', '', 'online', NULL, '{}',
                ?, ?, 'default')""",
        (now, now),
    )
    conn.commit()
    conn.close()

    fleet = FleetDeviceRegistry(get_db)
    fleet.ensure_tables()
    stamp = 1_700_000_000
    conn = get_db()
    conn.execute(
        """INSERT INTO axe_devices
        (id, name, ip_address, tenant_id, status, added_at, updated_at)
        VALUES ('fleet-1', 'Garage', '192.0.2.10', 'default', 'ONLINE', ?, ?)""",
        (stamp, stamp),
    )
    conn.execute(
        """INSERT INTO axe_devices
        (id, name, ip_address, tenant_id, status, added_at, updated_at)
        VALUES ('other-fleet', 'Other', '192.0.2.11', 'brave', 'ONLINE', ?, ?)""",
        (stamp, stamp),
    )
    conn.execute(
        """INSERT INTO axe_telemetry (ts, device_id, payload, tenant_id)
        VALUES (?, 'fleet-1', ?, 'default')""",
        (stamp, json.dumps({"hashrate_hs": 1, "temperature": 61, "ts": stamp})),
    )
    conn.commit()
    conn.close()

    seen = {}

    class _Engine:
        def __init__(self, *_args, **_kwargs):
            return None

        def is_armed(self, tenant_id=""):
            return False

        def preview_rules(self, devices=None, tenant_id=""):
            seen["devices"] = list(devices or [])
            seen["tenant_id"] = tenant_id
            return []

    def _refuse_core(*_args, **_kwargs):
        raise AssertionError("core device registry must not be constructed")

    monkeypatch.setattr(snapshot_enrichment, "_auto_pilot_engine", None)
    monkeypatch.setattr(snapshot_enrichment, "_auto_pilot_registry", None)
    monkeypatch.setattr("services.tenant.get_tenant_id", lambda: "default")
    monkeypatch.setattr("core.alerts.automation_engine.AutomationEngine", _Engine)
    monkeypatch.setattr(
        "core.registry.device_registry.DeviceRegistry.__init__", _refuse_core
    )

    context = snapshot_enrichment.build_auto_pilot_context()

    assert context["automation_preview"] == []
    assert seen["tenant_id"] == "default"
    assert [device.id for device in seen["devices"]] == ["fleet-1"]
    assert seen["devices"][0].name == "Garage"
    assert seen["devices"][0].current_telemetry["temperature"] == 61
    conn = sqlite3.connect(db_path)
    try:
        assert conn.execute("SELECT id FROM devices").fetchall() == [("core-1",)]
    finally:
        conn.close()
