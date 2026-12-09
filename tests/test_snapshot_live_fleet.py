"""A machine pushed by the agent must reach /api/snapshot before the next poll."""

from unittest.mock import MagicMock

from services import state
from services.snapshot_enrichment import enrich_snapshot


def test_live_cache_entry_appears_and_is_tenant_scoped(monkeypatch):
    monkeypatch.setattr(
        state,
        "axe_telemetry_cache",
        {
            "mine": {"device_id": "mine", "hashrate_hs": 1.2e12, "status": "ONLINE"},
            "theirs": {"device_id": "theirs", "hashrate_hs": 9e12, "status": "ONLINE"},
        },
    )
    reg = MagicMock()
    reg.list_devices.return_value = [{"id": "mine"}]
    out = enrich_snapshot({"axe_fleet": []}, axe_registry=reg)
    assert [d["device_id"] for d in out["axe_fleet"]] == ["mine"]


def test_live_cache_replaces_frozen_snapshot_entry(monkeypatch):
    monkeypatch.setattr(
        state, "axe_telemetry_cache", {"a": {"device_id": "a", "hashrate_hs": 2.0, "status": "ONLINE"}}
    )
    reg = MagicMock()
    reg.list_devices.return_value = [{"id": "a"}]
    out = enrich_snapshot(
        {"axe_fleet": [{"device_id": "a", "hashrate_hs": 1.0, "status": "ONLINE"}]}, axe_registry=reg
    )
    assert out["axe_fleet"] == [{"device_id": "a", "hashrate_hs": 2.0, "status": "ONLINE"}]
