"""Automation reaches the adapter only through the shared dispatch gate."""

import time
from unittest.mock import MagicMock

from core.models.device import Device, DeviceStatus


def _online_device():
    device = Device(
        id="auto-1",
        name="Bitaxe",
        model="Bitaxe Max",
        status=DeviceStatus.ONLINE,
    )
    device.current_telemetry = {
        "temperature": 50,
        "hashrate": 5e12,
        "timestamp": int(time.time()),
    }
    return device


def _wire(monkeypatch, device):
    monkeypatch.setenv("ENABLE_PHYSICAL_COMMANDS", "true")
    monkeypatch.setenv("ENABLE_AUTONOMOUS_COMMANDS", "true")
    import app as app_module

    monkeypatch.setattr(app_module._core_registry, "get_device", lambda _id: device)
    monkeypatch.setattr(
        app_module._core_registry, "update_device", lambda *a, **k: None
    )
    adapter = MagicMock()
    adapter.supports.return_value = True
    adapter.execute_command.return_value = {"success": True}
    monkeypatch.setattr(app_module, "get_adapter", lambda _device: adapter)
    monkeypatch.setattr(app_module, "_record_command", lambda *a, **k: None)
    return app_module, adapter


def test_automation_without_token_does_not_call_adapter(monkeypatch):
    app_module, adapter = _wire(monkeypatch, _online_device())

    result = app_module._execute_command_for_automation("auto-1", "restart", {})

    assert result["success"] is False
    assert result["code"] == "CONFIRMATION_REQUIRED"
    adapter.execute_command.assert_not_called()


def test_automation_callback_uses_adapter_arity(monkeypatch):
    app_module, adapter = _wire(monkeypatch, _online_device())
    monkeypatch.setattr(
        "services.command_gate.consume_confirmation", lambda *args, **kwargs: True
    )
    monkeypatch.setattr(
        "services.command_gate.record_dispatch_audit", lambda **kwargs: None
    )

    result = app_module._execute_command_for_automation(
        "auto-1", "restart", {}, confirmation_token="t" * 32
    )

    assert result["success"] is True
    adapter.execute_command.assert_called_once_with("restart", {})
