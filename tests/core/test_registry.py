"""Tests for core/registry/device_registry.py."""

import sqlite3

import pytest

from core.registry.device_registry import DeviceRegistry
from core.models.device import Device, DeviceStatus


def _insert_historical_device(db_path, device_id, name, tenant_id):
    now = "2020-01-01T00:00:00+00:00"
    conn = sqlite3.connect(db_path)
    conn.execute(
        """INSERT INTO devices
        (id, name, model, firmware, ip, hostname, mac, status, last_seen,
         metadata, created_at, updated_at, tenant_id)
        VALUES (?, ?, '', '', '', '', '', 'online', NULL, '{}', ?, ?, ?)""",
        (device_id, name, now, now, tenant_id),
    )
    conn.commit()
    conn.close()


def _device_ids(db_path):
    conn = sqlite3.connect(db_path)
    try:
        return [row[0] for row in conn.execute("SELECT id FROM devices ORDER BY id")]
    finally:
        conn.close()


@pytest.fixture
def registry(tmp_path):
    db_path = tmp_path / "test_devices.sqlite"
    return DeviceRegistry(str(db_path))


class TestDeviceRegistry:
    def test_add_and_get_device(self, registry):
        device = Device(name="Test Miner", model="Bitaxe Max", ip="192.168.1.50")
        registry.add_device(device)

        retrieved = registry.get_device(device.id)
        assert retrieved is not None
        assert retrieved.name == "Test Miner"
        assert retrieved.model == "Bitaxe Max"
        assert retrieved.ip == "192.168.1.50"

    def test_list_devices(self, registry):
        registry.add_device(Device(name="A", model="Bitaxe"))
        registry.add_device(Device(name="B", model="Bitaxe"))

        devices = registry.list_devices()
        assert len(devices) == 2
        assert {d.name for d in devices} == {"A", "B"}

    def test_update_device(self, registry):
        device = Device(name="Old Name", model="Bitaxe")
        registry.add_device(device)

        device.name = "New Name"
        device.status = DeviceStatus.ONLINE
        registry.update_device(device)

        retrieved = registry.get_device(device.id)
        assert retrieved.name == "New Name"
        assert retrieved.status == DeviceStatus.ONLINE

    def test_count_by_status(self, registry):
        d1 = Device(name="online", model="Bitaxe")
        d1.status = DeviceStatus.ONLINE
        d2 = Device(name="offline", model="Bitaxe")
        d2.status = DeviceStatus.OFFLINE
        d3 = Device(name="warning", model="Bitaxe")
        d3.status = DeviceStatus.WARNING

        registry.add_device(d1)
        registry.add_device(d2)
        registry.add_device(d3)

        counts = registry.count_by_status()
        assert counts["online"] == 1
        assert counts["offline"] == 1
        assert counts["warning"] == 1

    def test_count_by_status_is_tenant_scoped(self, registry):
        tenant_a = Device(name="tenant-a", model="Bitaxe", tenant_id="tenant-a")
        tenant_a.status = DeviceStatus.ONLINE
        tenant_b = Device(name="tenant-b", model="Bitaxe", tenant_id="tenant-b")
        tenant_b.status = DeviceStatus.OFFLINE
        registry.add_device(tenant_a)
        registry.add_device(tenant_b)

        counts = registry.count_by_status(tenant_id="tenant-a")

        assert counts["online"] == 1
        assert counts["offline"] == 0

    def test_mutations_do_not_write_devices_table(self, tmp_path):
        db_path = tmp_path / "persist.sqlite"
        registry = DeviceRegistry(str(db_path))
        device = Device(name="Persistent", model="Bitaxe")
        registry.add_device(device)
        device.name = "Renamed"
        registry.update_device(device)

        assert registry.get_device(device.id).name == "Renamed"
        assert _device_ids(db_path) == []
        assert registry.remove_device("missing") is False
        assert registry.remove_device(device.id) is True
        assert registry.get_device(device.id) is None
        assert _device_ids(db_path) == []

    def test_load_from_db_reads_historical_rows(self, tmp_path):
        db_path = tmp_path / "persist.sqlite"
        registry = DeviceRegistry(str(db_path))
        _insert_historical_device(db_path, "hist", "Historical", "acme")
        registry.load_from_db()

        assert registry.get_device("hist").name == "Historical"
        assert registry.remove_device("hist") is True

        survivor = DeviceRegistry(str(db_path))
        survivor.load_from_db()
        assert survivor.get_device("hist").name == "Historical"
        assert survivor.get_device("hist").tenant_id == "acme"
        assert _device_ids(db_path) == ["hist"]
