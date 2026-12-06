import json
import sqlite3
from datetime import datetime, timezone
from typing import Dict, List, Optional
from uuid import uuid4

from core.models.device import Device, DeviceStatus
from core.models.capability import Capability


def _utc_now():
    return datetime.now(timezone.utc)


class DeviceRegistry:
    """Leitura das linhas históricas em ``devices``.

    Add, update e remove mudam só a memória deste processo. Não inserem,
    atualizam nem apagam linhas. Dispositivo novo entra no registry da frota.
    A classe permanece até uma migração dos dados.
    """

    def __init__(self, db_path: str = "data/war_room.sqlite"):
        self.db_path = db_path
        self.devices: Dict[str, Device] = {}
        self._init_db()

    def _init_db(self):
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS devices (
                id TEXT PRIMARY KEY,
                name TEXT,
                model TEXT,
                firmware TEXT,
                ip TEXT,
                hostname TEXT,
                mac TEXT,
                status TEXT,
                last_seen TEXT,
                metadata TEXT,
                created_at TEXT,
                updated_at TEXT,
                tenant_id TEXT DEFAULT 'default'
            )
        """
        )
        # ── Fase 4 · B2: migrate legacy DBs (pre-tenant_id) ──
        # CREATE TABLE IF NOT EXISTS does NOT alter existing tables, so a DB
        # created before B2 lacks the tenant_id column. Add it if missing;
        # SQLite fills existing rows with the DEFAULT ('default').
        try:
            cols = [
                r[1] for r in cursor.execute("PRAGMA table_info(devices)").fetchall()
            ]
            if "tenant_id" not in cols:
                cursor.execute(
                    "ALTER TABLE devices ADD COLUMN tenant_id TEXT DEFAULT 'default'"
                )
        except sqlite3.Error:
            pass
        conn.commit()
        conn.close()

    def add_device(self, device: Device) -> Device:
        """Remember the device in this process. Does not write ``devices``."""
        device = self._ensure_capabilities(device)
        self.devices[device.id] = device
        return device

    def get_device(self, device_id: str, tenant_id: str = "") -> Optional[Device]:
        """Get a device, scoped to tenant if provided."""
        device = self.devices.get(device_id)
        if device is None:
            return None
        if tenant_id and device.tenant_id != tenant_id:
            return None
        return device

    def list_devices(
        self, status: Optional[DeviceStatus] = None, tenant_id: str = ""
    ) -> List[Device]:
        """List devices, optionally filtered by status and tenant."""
        if tenant_id:
            devices = [d for d in self.devices.values() if d.tenant_id == tenant_id]
        else:
            devices = list(self.devices.values())
        if status:
            return [d for d in devices if d.status == status]
        return devices

    def update_device(self, device: Device):
        """Update the in-memory device. Does not write ``devices``."""
        device.updated_at = _utc_now()
        self.devices[device.id] = device

    def remove_device(self, device_id: str, tenant_id: str = "") -> bool:
        """Drop a device from this process. Does not delete the ``devices`` row.

        Returns True only when this process held the device and the tenant
        matches. Historical rows stay until a migration.
        """
        device = self.devices.get(device_id)
        if device is None:
            return False
        if tenant_id and device.tenant_id != tenant_id:
            return False
        del self.devices[device_id]
        return True

    def load_from_db(self):
        """Carrega todos os devices do banco para memória"""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM devices")
        rows = cursor.fetchall()
        conn.close()

        for row in rows:
            metadata = {}
            try:
                metadata = json.loads(row[9]) if row[9] else {}
            except (json.JSONDecodeError, TypeError):
                metadata = {}

            tenant_id = row[12] if len(row) > 12 else "default"
            device = Device(
                id=row[0],
                name=row[1],
                model=row[2],
                firmware=row[3],
                ip=row[4],
                hostname=row[5],
                mac=row[6],
                status=DeviceStatus(row[7]),
                last_seen=datetime.fromisoformat(row[8]) if row[8] else None,
                metadata=metadata,
                created_at=datetime.fromisoformat(row[10]),
                updated_at=datetime.fromisoformat(row[11]),
                tenant_id=tenant_id,
            )
            device = self._ensure_capabilities(device)
            self.devices[device.id] = device

    def count_by_status(self, tenant_id: str = "") -> Dict[str, int]:
        """Count device statuses, optionally limited to one tenant."""
        result = {s.value: 0 for s in DeviceStatus}
        for d in self.devices.values():
            if tenant_id and d.tenant_id != tenant_id:
                continue
            result[d.status.value] += 1
        return result

    def _ensure_capabilities(self, device: Device) -> Device:
        """Populate device capabilities from the adapter if not already set."""
        if device.capabilities:
            return device
        try:
            # Lazy import to avoid circular dependencies.
            from core.adapters import get_adapter

            adapter = get_adapter(device)
            device.capabilities = adapter.get_capabilities()
        except Exception:
            # Unknown/unsupported devices keep empty capabilities.
            pass
        return device
