"""Human and automation share one gate in front of the adapter."""

import time

import pytest

from services.command_confirmation import issue_confirmation
from services.command_gate import authorize_adapter_dispatch


@pytest.fixture
def isolated_db(monkeypatch, tmp_path):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "gate.sqlite"))
    monkeypatch.setenv("ENABLE_PHYSICAL_COMMANDS", "true")
    monkeypatch.setenv("ENABLE_AUTONOMOUS_COMMANDS", "true")


def _allow(**overrides):
    now = int(time.time())
    payload = {
        "source": "human",
        "tenant_id": "tenant-a",
        "device_id": "miner-1",
        "command": "restart",
        "parameters": {},
        "confirmation_token": None,
        "observed_at": now,
        "require_confirmation": True,
        "now": now,
        "audit": lambda **kwargs: None,
    }
    payload.update(overrides)
    return payload, now


def test_missing_token_refuses_before_any_audit(isolated_db):
    calls = []
    payload, _now = _allow(audit=lambda **kwargs: calls.append(kwargs))

    decision = authorize_adapter_dispatch(**payload)

    assert decision.allowed is False
    assert decision.code == "CONFIRMATION_REQUIRED"
    assert calls == []


def test_stale_sample_refuses_without_consuming_token(isolated_db):
    issued = issue_confirmation("tenant-a", "miner-1", "restart", {})
    now = int(time.time())
    payload, _ignored = _allow(
        confirmation_token=issued["confirmation_token"],
        observed_at=now - 500,
        now=now,
    )

    decision = authorize_adapter_dispatch(**payload)

    assert decision.allowed is False
    assert decision.code == "SAMPLE_STALE"
    retry, _now = _allow(
        confirmation_token=issued["confirmation_token"],
        observed_at=now,
    )
    assert authorize_adapter_dispatch(**retry).allowed is True


def _audit_fails(**kwargs):
    raise RuntimeError("disk full")


def test_audit_failure_refuses(isolated_db):
    issued = issue_confirmation("tenant-a", "miner-1", "restart", {})
    payload, _now = _allow(
        confirmation_token=issued["confirmation_token"],
        audit=_audit_fails,
    )

    decision = authorize_adapter_dispatch(**payload)

    assert decision.allowed is False
    assert decision.code == "AUDIT_FAILED"


def test_flags_stay_default_deny(monkeypatch, tmp_path):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "gate.sqlite"))
    monkeypatch.delenv("ENABLE_PHYSICAL_COMMANDS", raising=False)
    monkeypatch.delenv("ENABLE_AUTONOMOUS_COMMANDS", raising=False)
    payload, _now = _allow(require_confirmation=False)

    human = authorize_adapter_dispatch(**payload)
    payload["source"] = "automation"
    autonomous = authorize_adapter_dispatch(**payload)

    assert human.code == "PHYSICAL_COMMANDS_DISABLED"
    assert autonomous.code == "AUTONOMOUS_COMMANDS_DISABLED"


def test_autopilot_executor_does_not_reach_the_connector(monkeypatch):
    import app as app_module
    import axe_fleet.routes as fleet_routes
    from unittest.mock import MagicMock

    monkeypatch.setenv("ENABLE_PHYSICAL_COMMANDS", "true")
    monkeypatch.setenv("ENABLE_AUTONOMOUS_COMMANDS", "true")
    registry = MagicMock()
    registry.get_device.return_value = {
        "id": "miner-1",
        "ip_address": "192.0.2.10",
        "capabilities": {"restart": True},
        "agent_managed": 0,
        "current_telemetry": {"timestamp": int(time.time()), "hashrate_hs": 1},
    }
    monkeypatch.setattr(fleet_routes, "_registry", registry)
    connector = MagicMock()
    monkeypatch.setattr(fleet_routes, "AxeOSConnector", connector)
    monkeypatch.setattr(fleet_routes, "_log_audit", MagicMock())
    monkeypatch.setattr(
        fleet_routes,
        "_fleet_device_for_safety",
        lambda device, tenant_id: device,
    )
    safety = MagicMock()
    safety.validate_command.return_value.allowed = True
    monkeypatch.setattr(fleet_routes, "_safety_engine", safety)

    with app_module.app.app_context():
        response, status = fleet_routes._execute_device_command(
            "miner-1", "restart", tenant_id="default"
        )

    assert status == 403
    assert response.get_json()["code"] == "CONFIRMATION_REQUIRED"
    connector.assert_not_called()
    registry.enqueue_agent_command.assert_not_called()


def test_authorized_human_and_automation_share_success(isolated_db):
    issued = issue_confirmation("tenant-a", "miner-1", "restart", {})
    payload, _now = _allow(confirmation_token=issued["confirmation_token"])

    human = authorize_adapter_dispatch(**payload)
    issued_again = issue_confirmation("tenant-a", "miner-1", "pause", {})
    payload.update(
        source="automation",
        command="pause",
        confirmation_token=issued_again["confirmation_token"],
    )
    autonomous = authorize_adapter_dispatch(**payload)

    assert human.allowed is True
    assert autonomous.allowed is True
