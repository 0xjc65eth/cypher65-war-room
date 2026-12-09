"""Fleet tenant scoping fails closed (security audit).

- enrich_snapshot without an initialized registry must not leak the poll
  snapshot / live cache fleet (operator's machines) to the caller.
- get_recent_telemetry with an empty tenant_id must not read every tenant's
  rows for a device id.
"""

import json
import sqlite3
from unittest.mock import MagicMock, patch

import pytest

from services import state
from services.snapshot_enrichment import enrich_snapshot


OPERATOR_FLEET = [{"device_id": "op-1", "hashrate_hs": 5e12, "status": "ONLINE"}]


@pytest.fixture
def enforced(monkeypatch):
    """Multi-user mode: keys, accounts or a cloud deploy exist."""
    monkeypatch.setattr("services.tenant.auth_enforced", lambda: True)


def test_open_self_host_without_registry_keeps_operator_fleet(monkeypatch):
    # Open mode: no keys, no accounts, not cloud. The only user is the
    # operator, so the unscoped fleet is theirs.
    monkeypatch.setattr("services.tenant.auth_enforced", lambda: False)
    monkeypatch.setattr(state, "axe_telemetry_cache", {})
    with patch("axe_fleet.routes._registry", None):
        out = enrich_snapshot({"axe_fleet": list(OPERATOR_FLEET)}, axe_registry=None)
    assert [d["device_id"] for d in out["axe_fleet"]] == ["op-1"]


def test_snapshot_without_registry_returns_empty_fleet(monkeypatch, enforced):
    monkeypatch.setattr(state, "axe_telemetry_cache", {})
    with patch("axe_fleet.routes._registry", None):
        out = enrich_snapshot({"axe_fleet": list(OPERATOR_FLEET)}, axe_registry=None)
    assert out["axe_fleet"] == []


def test_snapshot_without_registry_ignores_live_cache(monkeypatch, enforced):
    monkeypatch.setattr(
        state,
        "axe_telemetry_cache",
        {"other": {"device_id": "other", "hashrate_hs": 9e12, "status": "ONLINE"}},
    )
    with patch("axe_fleet.routes._registry", None):
        out = enrich_snapshot({"axe_fleet": []}, axe_registry=None)
    assert out["axe_fleet"] == []


def test_snapshot_with_registry_still_scopes(monkeypatch):
    monkeypatch.setattr(state, "axe_telemetry_cache", {})
    reg = MagicMock()
    reg.list_devices.return_value = [{"id": "op-1"}]
    out = enrich_snapshot({"axe_fleet": list(OPERATOR_FLEET)}, axe_registry=reg)
    assert [d["device_id"] for d in out["axe_fleet"]] == ["op-1"]


@pytest.fixture
def registry(tmp_path):
    from axe_fleet.registry import DeviceRegistry

    db_path = str(tmp_path / "fleet.sqlite")

    def get_db():
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        return conn

    reg = DeviceRegistry(get_db)
    reg.ensure_tables()
    conn = get_db()
    for tenant in ("alpha", "beta"):
        conn.execute(
            "INSERT INTO axe_telemetry (ts, device_id, payload, tenant_id) VALUES (?, 'shared', ?, ?)",
            (1_700_000_000, json.dumps({"hashrate_hs": 1, "owner": tenant}), tenant),
        )
    conn.commit()
    conn.close()
    return reg


@pytest.mark.parametrize("tenant_id", ["", "   ", None])
def test_recent_telemetry_empty_tenant_returns_nothing(registry, tenant_id):
    assert registry.get_recent_telemetry("shared", tenant_id=tenant_id) == []
    assert registry.get_telemetry_chart_data("shared", tenant_id=tenant_id)["ts"] == []


def test_recent_telemetry_named_tenant_sees_only_own_rows(registry):
    rows = registry.get_recent_telemetry("shared", tenant_id="alpha")
    assert [r["payload"]["owner"] for r in rows] == ["alpha"]


def test_device_control_bridge_scopes_by_row_tenant():
    from routes import device_control

    reg = MagicMock()
    reg.get_recent_telemetry.return_value = []
    with patch.object(device_control, "_registry", reg):
        device_control._dict_to_device(
            {"id": "d1", "name": "m", "status": "ONLINE", "tenant_id": "alpha"}
        )
    reg.get_recent_telemetry.assert_called_once_with("d1", limit=1, tenant_id="alpha")
