"""
CYPHER65 // Device Control — Unified Command Endpoint
=====================================================
POST /api/devices/<device_id>/command

Validates commands through SafetyEngine, dispatches to the correct adapter
(AxeOSConnector for Bitaxe/AxeOS, CgminerAdapter for cgminer-family),
and returns the execution result.

Read-only fallback: if a command is not supported by the firmware/adapter,
returns a clear error — never simulates execution.

Supports BOTH registry shapes:
  - core/registry/device_registry.CoreDeviceRegistry  → Device objects
  - axe_fleet/registry.DeviceRegistry                 → dicts
"""

import json
import logging
import os
import time
from typing import Any, Callable, Dict, List, Optional

from flask import Blueprint, jsonify, request

from services.tenant import log_audit, require_tenant, role_required
from services.command_confirmation import (
    consume_confirmation as _consume_persisted_confirmation,
    issue_confirmation as _issue_persisted_confirmation,
)
from services.command_gate import authorize_adapter_dispatch
from services.safety_policy import can_execute_physical_command
from services import operation_ledger
from services.pool_intelligence import (
    PoolConfigurationError,
    PoolRollbackError,
    claim_pool_rollback_target,
    load_pool_rollback_target,
    rollback_encryption_ready,
    run_pool_dry_run,
    store_pool_rollback_target,
    validate_pool_configuration,
)

from core.adapters.bitaxe_adapter import BitaxeAdapter
from core.adapters.cgminer_adapter import CgminerAdapter
from core.models.device import Device, DeviceStatus
from core.safety.safety_engine import SafetyEngine

log = logging.getLogger("cypher65.device_control")

# ── Registry injected from app.py ──────────────────────────────────────
_registry = None
_safety: Optional[SafetyEngine] = None
_record_cb: Optional[Callable] = None  # app._record_command — audits every attempt

CONFIRMATION_TTL_SECONDS = 120


def init_device_control(
    registry,
    safety_engine: Optional[SafetyEngine] = None,
    record_command: Optional[Callable] = None,
):
    """Inject DeviceRegistry and SafetyEngine. Called from app.py."""
    global _registry, _safety, _record_cb
    _registry = registry
    _safety = safety_engine or SafetyEngine()
    _record_cb = record_command


device_control_bp = Blueprint("device_control", __name__)


# ── Helpers: normalize core Device objects vs axe-fleet dicts ──────────


def _is_core_device(device: Any) -> bool:
    """True if the registry returned a core Device object (not a dict)."""
    return isinstance(device, Device)


def _fw_and_ip(device: Device, raw: Any) -> tuple:
    """Return (firmware, ip) from either a Device object or a registry dict."""
    if _is_core_device(raw):
        return (raw.firmware or ""), (raw.ip or "")
    return (raw.get("firmware") or ""), (raw.get("ip_address") or "")


def _capability_map(device: Device, raw: Any) -> Dict[str, bool]:
    """Build {capability_name: supported} from a Device object (List[Capability])
    or a registry dict (flags dict OR list of dicts)."""
    if _is_core_device(raw):
        caps = device.capabilities or []
        return {c.name: bool(c.supported) for c in caps if getattr(c, "name", None)}
    caps = raw.get("capabilities") or {}
    if isinstance(caps, dict):
        return {str(k): bool(v) for k, v in caps.items()}
    if isinstance(caps, list):
        out = {}
        for c in caps:
            if isinstance(c, dict):
                out[str(c.get("name", ""))] = bool(c.get("supported", False))
            elif getattr(c, "name", None):
                out[c.name] = bool(c.supported)
        return out
    return {}


# ── Helper: convert registry entry → core Device object ─────────────────
def _dict_to_device(d: Any) -> Device:
    """Return a core Device from either a Device object or a registry dict."""
    if _is_core_device(d):
        return d
    status_map = {
        "ONLINE": DeviceStatus.ONLINE,
        "HASHING": DeviceStatus.ONLINE,
        "IDLE": DeviceStatus.ONLINE,
        "WARNING": DeviceStatus.WARNING,
        "OFFLINE": DeviceStatus.OFFLINE,
        "CRITICAL": DeviceStatus.CRITICAL,
        "ERROR": DeviceStatus.CRITICAL,
    }
    device = Device(
        id=d.get("id", ""),
        name=d.get("name", ""),
        model=d.get("model", ""),
        firmware=d.get("firmware", ""),
        ip=d.get("ip_address"),
        hostname=d.get("hostname"),
        status=status_map.get(d.get("status", "OFFLINE"), DeviceStatus.OFFLINE),
    )
    # Attach telemetry snapshot if the registry supports it
    tel = d.get("current_telemetry")
    # Trust only well-formed telemetry — must carry a hashrate key
    # (axe_fleet uses hashrate_hs, core uses the canonical hashrate).
    # Legacy broken stubs {"device_id": ...} are never attached.
    if isinstance(tel, dict) and ("hashrate_hs" in tel or "hashrate" in tel):
        device.current_telemetry = tel
    elif _registry and hasattr(_registry, "get_recent_telemetry"):
        try:
            # Scope to the row's own tenant: the registry fails closed on ''.
            tel_raw = _registry.get_recent_telemetry(
                d["id"], limit=1, tenant_id=str(d.get("tenant_id") or "")
            )
            # Trust only well-formed telemetry payloads (must carry a
            # hashrate key) — legacy broken stubs are ignored.
            if tel_raw:
                payload = tel_raw[0].get("payload", {})
                if isinstance(payload, dict) and (
                    "hashrate_hs" in payload or "hashrate" in payload
                ):
                    device.current_telemetry = payload
        except Exception as e:  # defensive — telemetry is best-effort
            log.debug("[device_control] telemetry attach failed: %s", e)
    return device


# ── Helper: build adapter based on firmware ────────────────────────────
def _build_adapter(raw: Any, device: Device):
    """Build the appropriate adapter for this device's firmware.
    Returns None if firmware is unknown/unsupported (read-only)."""
    firmware, ip = _fw_and_ip(device, raw)
    firmware = firmware.lower()

    if "axeos" in firmware or "bitaxe" in firmware or "esp-miner" in firmware:
        return BitaxeAdapter(device, api_url=f"http://{ip}")
    if ip:
        # Try cgminer adapter for Antminer, Whatsminer, Braiins OS, etc.
        return CgminerAdapter(device, host=ip)

    log.warning("[device_control] unknown firmware for %s: %s", device.id, firmware)
    return None


# ── Known commands with metadata ───────────────────────────────────────
COMMAND_META = {
    "restart": {
        "label": "Restart",
        "requires_confirmation": True,
        "risk_level": "medium",
        "description": "Reboot the miner (goes offline for ~30s)",
    },
    "identify": {
        "label": "Identify",
        "requires_confirmation": True,
        "risk_level": "low",
        "description": "Flash LED/screen to locate the device",
    },
    "pause": {
        "label": "Pause",
        "requires_confirmation": True,
        "risk_level": "medium",
        "description": "Pause mining temporarily (AxeOS 2.4+)",
    },
    "resume": {
        "label": "Resume",
        "requires_confirmation": True,
        "risk_level": "low",
        "description": "Resume mining after pause",
    },
    "set_frequency": {
        "label": "Set frequency",
        "requires_confirmation": True,
        "risk_level": "high",
        "description": "Change ASIC frequency (can affect power and thermals)",
    },
    "update_pool": {
        "label": "Update pool",
        "requires_confirmation": True,
        "risk_level": "high",
        "description": "Change the miner pool configuration",
    },
}


_SENSITIVE_FIELD_NAMES = {
    "api_key",
    "apikey",
    "auth",
    "authorization",
    "credential",
    "credentials",
    "passphrase",
    "private_key",
    "privatekey",
    "secret",
    "stratumurl",
    "poolurl",
    "stratumuser",
    "pooluser",
    "worker",
}
_SENSITIVE_FIELD_SUFFIXES = ("password", "secret", "token")


def redact_command_data(value: Any) -> Any:
    """Return a JSON-like copy with credential-shaped fields redacted.

    Command payloads can be extended by firmware integrations, so audit and
    API output must not rely on a fixed list of today's adapter parameters.
    """
    if isinstance(value, dict):
        redacted = {}
        for key, item in value.items():
            normalized = str(key).strip().lower().replace("-", "_")
            compact = normalized.replace("_", "")
            if (
                normalized in _SENSITIVE_FIELD_NAMES
                or compact in _SENSITIVE_FIELD_NAMES
                or compact.endswith(_SENSITIVE_FIELD_SUFFIXES)
            ):
                redacted[key] = "[REDACTED]"
            else:
                redacted[key] = redact_command_data(item)
        return redacted
    if isinstance(value, list):
        return [redact_command_data(item) for item in value]
    if isinstance(value, tuple):
        return tuple(redact_command_data(item) for item in value)
    return value


def _validated_command_parameters(
    command: str, parameters: Dict[str, Any]
) -> Dict[str, Any]:
    """Return the canonical command payload before any safety/side-effect gate."""
    if command != "update_pool":
        return parameters
    return validate_pool_configuration(parameters).to_adapter_parameters()


def _record_attempt(
    device_id: str, command: str, parameters: Dict[str, Any], result: Dict[str, Any]
):
    """Audit an attempt without persisting credentials from command payloads."""
    if _record_cb is None:
        return
    try:
        _record_cb(
            device_id,
            command,
            redact_command_data(parameters),
            redact_command_data(result),
        )
    except Exception as e:
        log.warning("[device_control] record_command callback failed: %s", e)


def _request_json_object():
    """Return a JSON object body, or a JSON-safe 400 response.

    Flask returns lists and scalar JSON values successfully. Command routes
    accept objects only, so validate the envelope before accessing ``.get``.
    """
    data = request.get_json(silent=True)
    if data is None:
        return {}, None
    if not isinstance(data, dict):
        return None, (
            jsonify({"success": False, "error": "JSON body must be an object"}),
            400,
        )
    return data, None


def _capability_metadata(raw: Any, device: Device, command: str) -> Dict[str, Any]:
    """Return command metadata declared by the device capability, if present."""
    if _is_core_device(raw):
        for capability in device.capabilities or []:
            if getattr(capability, "name", "") == command:
                risk = getattr(capability, "risk_level", None)
                return {
                    "requires_confirmation": bool(
                        getattr(capability, "requires_confirmation", False)
                    ),
                    "risk_level": getattr(risk, "value", risk) or "low",
                }
        return {}

    capabilities = raw.get("capabilities") or {}
    if isinstance(capabilities, list):
        for capability in capabilities:
            if isinstance(capability, dict) and capability.get("name") == command:
                return {
                    "requires_confirmation": bool(
                        capability.get("requires_confirmation", False)
                    ),
                    "risk_level": capability.get("risk_level") or "low",
                }
    return {}


def _command_metadata(raw: Any, device: Device, command: str) -> Dict[str, Any]:
    """Merge safety metadata without allowing either source to lower a gate."""
    defaults = dict(COMMAND_META.get(command, {}))
    capability = _capability_metadata(raw, device, command)
    metadata = {**defaults, **capability}
    metadata["requires_confirmation"] = bool(
        defaults.get("requires_confirmation") or capability.get("requires_confirmation")
    )
    risk_rank = {"low": 0, "medium": 1, "high": 2, "critical": 3}
    default_risk = str(defaults.get("risk_level") or "low").lower()
    capability_risk = str(capability.get("risk_level") or "low").lower()
    metadata["risk_level"] = max(
        (default_risk, capability_risk), key=lambda risk: risk_rank.get(risk, 0)
    )
    metadata.setdefault("label", command.replace("_", " ").title())
    return metadata


def _confirmation_phrase(command: str) -> str:
    return f"CONFIRM {command.upper()}"


def _confirmation_binding(
    tenant_id: str, device_id: str, command: str, parameters: Dict[str, Any]
) -> Optional[str]:
    """Create a stable, strict binding for a one-time approval token."""
    try:
        return json.dumps(
            {
                "tenant_id": tenant_id or "default",
                "device_id": device_id,
                "command": command,
                "parameters": parameters,
            },
            allow_nan=False,
            separators=(",", ":"),
            sort_keys=True,
        )
    except (TypeError, ValueError):
        return None


def _issue_confirmation(binding: str) -> str:
    """Compatibility wrapper over the durable multi-process store."""
    parsed = json.loads(binding)
    issued = _issue_persisted_confirmation(
        parsed["tenant_id"],
        parsed["device_id"],
        parsed["command"],
        parsed["parameters"],
        now=int(time.time()),
    )
    return issued["confirmation_token"]


def _consume_confirmation(token: Any, binding: str) -> tuple[bool, str]:
    """Consume an approval atomically; mismatches and replays fail closed."""
    if not isinstance(token, str) or not token.strip():
        return False, "A one-time human confirmation is required before this command."
    try:
        parsed = json.loads(binding)
        valid = _consume_persisted_confirmation(
            token,
            parsed["tenant_id"],
            parsed["device_id"],
            parsed["command"],
            parsed["parameters"],
            now=int(time.time()),
        )
    except (KeyError, TypeError, ValueError, json.JSONDecodeError):
        valid = False
    if not valid:
        return False, "Confirmation is mismatched, expired, or was already used."
    return True, ""


def _dispatch_refusal(
    decision: Any,
    device_id: str,
    command: str,
    parameters: Dict[str, Any],
    *,
    risk_level: str = "",
) -> Any:
    """Map a shared gate refusal to the command API. The adapter is not called."""

    code = getattr(decision, "code", "") or ""
    if code == "SAMPLE_STALE":
        record = {
            "success": False,
            "allowed": False,
            "error": "A fresh telemetry sample is required before this command.",
            "reason": "sample_stale",
        }
        _record_attempt(device_id, command, parameters, record)
        return jsonify({**record, "device_id": device_id, "command": command}), 409
    if code == "AUDIT_FAILED":
        record = {
            "success": False,
            "allowed": False,
            "error": "The command audit could not be recorded.",
            "reason": "audit_failed",
        }
        _record_attempt(device_id, command, parameters, record)
        return jsonify({**record, "device_id": device_id, "command": command}), 503
    if code == "PHYSICAL_COMMANDS_DISABLED":
        record = {
            "success": False,
            "allowed": False,
            "error": "physical commands are disabled by deployment policy",
            "reason": "deployment_policy_disabled",
            "read_only": True,
        }
        _record_attempt(device_id, command, parameters, record)
        return jsonify(record), 503
    if code == "CONFIRMATION_REQUIRED":
        reason = "A one-time human confirmation is required before this command."
    else:
        reason = "Confirmation is mismatched, expired, or was already used."
    record = {
        "success": False,
        "allowed": False,
        "error": reason,
        "reason": reason,
        "risk_level": risk_level,
        "requires_confirmation": True,
    }
    _record_attempt(device_id, command, parameters, record)
    return (
        jsonify(
            {
                "success": False,
                "error": reason,
                "device_id": device_id,
                "command": command,
                "requires_confirmation": True,
                "confirmation_phrase": _confirmation_phrase(command),
                "confirmation_endpoint": f"/api/devices/{device_id}/command/confirmation",
                "risk_level": risk_level,
            }
        ),
        403,
    )


def _safe_execution_failure() -> Dict[str, Any]:
    """Keep transport and firmware internals in server logs, not API output."""
    return {
        "success": False,
        "error": "The device did not accept the command. Verify connectivity and firmware before retrying.",
    }


def _pool_rollback_observation(
    raw: Any, requested_parameters: Dict[str, Any]
) -> Dict[str, Any]:
    """Return a recent, complete previous pool target or fail closed."""
    previous = _observed_pool_parameters(raw)
    observed_at = _observed_device_state(raw).get("observed_at") or 0
    try:
        max_age = int(
            os.environ.get("POOL_ROLLBACK_OBSERVATION_MAX_AGE_SECONDS", "120")
        )
    except (TypeError, ValueError):
        max_age = 120
    max_age = max(10, min(max_age, 600))
    now = int(time.time())
    if (
        not previous
        or not observed_at
        or observed_at > now + 30
        or now - observed_at > max_age
    ):
        raise PoolRollbackError("rollback_observation_unavailable")
    if operation_ledger.payload_hash(previous) == operation_ledger.payload_hash(
        requested_parameters
    ):
        raise PoolRollbackError("pool_configuration_unchanged")
    return previous


@device_control_bp.route(
    "/api/devices/<device_id>/command/confirmation", methods=["POST"]
)
@require_tenant
@role_required("member")
def issue_device_command_confirmation(device_id: str, tenant_id: str = ""):
    """Issue a short-lived approval after the operator types the confirmation.

    The resulting token is bound to this tenant, device, command, and exact
    parameters. It can be consumed once by the execution endpoint and is not
    persisted as a one-way token digest so multi-process deployments enforce
    the same single-use approval.
    """
    if _registry is None:
        return jsonify({"success": False, "error": "registry not initialized"}), 500

    raw = _registry.get_device(device_id, tenant_id=tenant_id)
    if not raw:
        return jsonify({"success": False, "error": "device not found"}), 404

    data, error_response = _request_json_object()
    if error_response:
        return error_response

    command_value = data.get("command") or ""
    if not isinstance(command_value, str):
        return jsonify({"success": False, "error": "command must be a string"}), 400
    command = command_value.strip().lower()
    parameters = data.get("parameters")
    if parameters is None:
        parameters = {}
    elif not isinstance(parameters, dict):
        return jsonify({"success": False, "error": "parameters must be an object"}), 400

    try:
        parameters = _validated_command_parameters(command, parameters)
    except PoolConfigurationError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400

    device = _dict_to_device(raw)
    caps = _capability_map(device, raw)
    if not command or not caps.get(command):
        return (
            jsonify(
                {"success": False, "error": "command is not supported by this device"}
            ),
            400,
        )

    metadata = _command_metadata(raw, device, command)
    if not metadata["requires_confirmation"]:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "this command does not require confirmation",
                }
            ),
            400,
        )

    if _safety:
        result = _safety.validate_command(device, command, parameters)
        if not result.allowed:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": result.reason or "Command blocked by safety engine",
                        "device_id": device_id,
                        "command": command,
                        "violations": result.violations,
                    }
                ),
                403,
            )

    phrase = _confirmation_phrase(command)
    if data.get("confirmation") != phrase:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Type '{phrase}' to confirm this command.",
                    "confirmation_phrase": phrase,
                }
            ),
            400,
        )

    if command == "update_pool":
        pool_dry_run = run_pool_dry_run(parameters)
        if not pool_dry_run.ready:
            public_dry_run = pool_dry_run.to_public_dict()
            record = {
                "success": False,
                "allowed": False,
                "reason": "pool_preflight_failed",
                "pool_dry_run": public_dry_run,
            }
            _record_attempt(device_id, command, parameters, record)
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "pool destination did not pass the read-only preflight",
                        "pool_dry_run": public_dry_run,
                    }
                ),
                422,
            )

    binding = _confirmation_binding(tenant_id, device_id, command, parameters)
    if binding is None:
        return (
            jsonify(
                {"success": False, "error": "parameters must be valid JSON values"}
            ),
            400,
        )

    response = jsonify(
        {
            "success": True,
            "confirmation_token": _issue_confirmation(binding),
            "expires_in_seconds": CONFIRMATION_TTL_SECONDS,
            "command": command,
            "device_id": device_id,
        }
    )
    response.status_code = 201
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


@device_control_bp.route("/api/devices/<device_id>/command", methods=["POST"])
@require_tenant
@role_required("member")
def execute_device_command(device_id: str, tenant_id: str = ""):
    """Execute a command on a device (scoped to the request tenant).

    JSON body:
      {
        "command": "restart|identify|pause|resume",
        "parameters": {},
        "dry_run": true,
        "confirmation_token": "required for state-changing commands"
      }

    Flow:
      1. Lookup device in registry (scoped by tenant)
      2. Check if command is supported via capabilities
      3. Validate through SafetyEngine (blocked → 403, audited)
      4. Consume a server-side confirmation token when required
      5. Execute via adapter (record result)
      6. Record restart cooldown if applicable
      7. Return result

    Returns 400 if command not supported / validation fails.
    Returns 403 if blocked by the SafetyEngine.
    Returns 503 if device unreachable.
    Returns 200 on success.
    """
    if _registry is None:
        return jsonify({"success": False, "error": "registry not initialized"}), 500

    data, error_response = _request_json_object()
    if error_response:
        return error_response

    command_value = data.get("command") or ""
    if not isinstance(command_value, str):
        return jsonify({"success": False, "error": "command must be a string"}), 400
    command = command_value.strip().lower()
    parameters = data.get("parameters")
    if parameters is None:
        parameters = {}
    elif not isinstance(parameters, dict):
        return jsonify({"success": False, "error": "parameters must be an object"}), 400
    dry_run = data.get("dry_run", True)
    if not isinstance(dry_run, bool):
        return jsonify({"success": False, "error": "dry_run must be a boolean"}), 400
    idempotency_key = str(request.headers.get("Idempotency-Key") or "").strip()
    if idempotency_key and (
        len(idempotency_key) > 128
        or not all(char.isalnum() or char in "-_.:" for char in idempotency_key)
    ):
        return jsonify({"success": False, "error": "invalid idempotency key"}), 400

    if not command:
        return jsonify({"success": False, "error": "command is required"}), 400
    if not isinstance(parameters, dict):
        return jsonify({"success": False, "error": "parameters must be an object"}), 400

    try:
        parameters = _validated_command_parameters(command, parameters)
    except PoolConfigurationError as exc:
        record = {
            "success": False,
            "allowed": False,
            "reason": str(exc),
            "risk_level": "high",
            "requires_confirmation": True,
        }
        _record_attempt(device_id, command, parameters, record)
        return jsonify({"success": False, "error": str(exc)}), 400

    # Recover a previously claimed operation before consulting mutable device
    # state. A reboot may temporarily remove the miner from the registry; that
    # must not turn a lost-response retry into a second physical dispatch.
    if idempotency_key:
        existing = operation_ledger.get_by_idempotency(
            tenant_id or "default", "physical_command", idempotency_key
        )
        if existing:
            same_request = bool(
                existing.get("request_hash")
                == operation_ledger.payload_hash(parameters)
                and existing.get("target") == device_id
                and existing.get("action") == command
            )
            if not same_request:
                return (
                    jsonify(
                        {
                            "success": False,
                            "error": "idempotency key was already used for another command",
                        }
                    ),
                    409,
                )
            existing_result = existing.get("safe_result") or {}
            existing_reconciliation = existing.get("reconciliation_state")
            return jsonify(
                {
                    "success": existing.get("ack_state") == "acknowledged",
                    "duplicate": True,
                    "device_id": device_id,
                    "command": command,
                    "operation_id": existing["operation_id"],
                    "ack": {"state": existing.get("ack_state")},
                    "reconciliation": {"state": existing_reconciliation},
                    "phase": (
                        "verified"
                        if existing_reconciliation == "confirmed"
                        else (existing_result.get("reboot_evidence") or {}).get("phase")
                    ),
                    "audit": existing_result.get("audit") or {"state": "failed"},
                }
            )

    # 1. Lookup device (tenant-scoped) only for a new operation.
    raw = _registry.get_device(device_id, tenant_id=tenant_id)
    if not raw:
        return jsonify({"success": False, "error": "device not found"}), 404

    # Normalize to a core Device for the SafetyEngine
    device = _dict_to_device(raw)

    # 2. Check if command is supported via capabilities
    caps = _capability_map(device, raw)
    cap_map = {
        "restart": "restart",
        "identify": "identify",
        "pause": "pause",
        "resume": "resume",
        "configure": "configure",
    }
    cap_key = cap_map.get(command, command)
    if not caps.get(cap_key):
        record = {
            "success": False,
            "error": f"'{command}' not supported by this device",
            "reason": f"'{command}' not supported by this device",
        }
        _record_attempt(device_id, command, parameters, record)
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"'{command}' not supported by this device",
                    "device_id": device_id,
                    "supported_commands": [k for k, v in caps.items() if v],
                    "read_only": True,
                }
            ),
            400,
        )

    # 3. Validate through SafetyEngine
    safety_result = None
    if _safety:
        safety_result = _safety.validate_command(device, command, parameters)
        if not safety_result.allowed:
            record = {
                "success": False,
                "allowed": False,
                "reason": safety_result.reason,
                "risk_level": (
                    safety_result.risk_level.value
                    if safety_result.risk_level
                    else "unknown"
                ),
                "requires_confirmation": safety_result.requires_confirmation,
            }
            _record_attempt(device_id, command, parameters, record)
            return (
                jsonify(
                    {
                        "success": False,
                        "error": safety_result.reason
                        or "Command blocked by safety engine",
                        "device_id": device_id,
                        "command": command,
                        "violations": safety_result.violations,
                        "requires_confirmation": safety_result.requires_confirmation,
                        "risk_level": (
                            safety_result.risk_level.value
                            if safety_result.risk_level
                            else "unknown"
                        ),
                    }
                ),
                403,
            )

    # Read-only is the API default. A caller must explicitly opt into physical
    # execution; dry-runs still traverse capability and safety validation and
    # are recorded in the same audit stream.
    if dry_run:
        pool_dry_run = None
        if command == "update_pool":
            pool_dry_run = run_pool_dry_run(parameters).to_public_dict()
            if not pool_dry_run["ready"]:
                record = {
                    "success": False,
                    "dry_run": True,
                    "read_only": True,
                    "allowed": False,
                    "reason": "pool_preflight_failed",
                    "pool_dry_run": pool_dry_run,
                }
                _record_attempt(device_id, command, parameters, record)
                return (
                    jsonify(
                        {
                            **record,
                            "device_id": device_id,
                            "command": command,
                            "parameters": redact_command_data(parameters),
                        }
                    ),
                    422,
                )
        record = {
            "success": True,
            "dry_run": True,
            "read_only": True,
            "allowed": True,
            "would_require_confirmation": bool(
                _command_metadata(raw, device, command)["requires_confirmation"]
            )
            or bool(safety_result and safety_result.requires_confirmation),
        }
        if pool_dry_run is not None:
            record["pool_dry_run"] = pool_dry_run
        _record_attempt(device_id, command, parameters, record)
        return jsonify(
            {
                **record,
                "device_id": device_id,
                "command": command,
                "parameters": redact_command_data(parameters),
            }
        )

    # Deployment-level kill switch.  Dry-runs have already returned above;
    # only a real side effect reaches this gate.  Licensing, role and a valid
    # confirmation token are necessary but never sufficient to bypass it.
    if not dry_run and not can_execute_physical_command():
        record = {
            "success": False,
            "allowed": False,
            "error": "physical commands are disabled by deployment policy",
            "reason": "deployment_policy_disabled",
            "read_only": True,
        }
        _record_attempt(device_id, command, parameters, record)
        return jsonify(record), 503

    rollback_target = None
    if command == "update_pool":
        if not rollback_encryption_ready():
            record = {
                "success": False,
                "allowed": False,
                "reason": "rollback_encryption_unavailable",
            }
            _record_attempt(device_id, command, parameters, record)
            return (
                jsonify(
                    {
                        **record,
                        "error": "a stable encrypted rollback target is required",
                    }
                ),
                503,
            )
        try:
            rollback_target = _pool_rollback_observation(raw, parameters)
        except PoolRollbackError as exc:
            record = {"success": False, "allowed": False, "reason": exc.code}
            _record_attempt(device_id, command, parameters, record)
            return (
                jsonify(
                    {
                        **record,
                        "error": "a recent complete previous pool observation is required",
                    }
                ),
                409,
            )

    # 4. Human and automation share authorize_adapter_dispatch. Metadata is
    # never just a UI hint: no token, no fresh sample, or a failed audit
    # returns before the adapter is built.
    metadata = _command_metadata(raw, device, command)
    confirmation_required = bool(metadata["requires_confirmation"]) or bool(
        safety_result and safety_result.requires_confirmation
    )
    decision = authorize_adapter_dispatch(
        source="human",
        tenant_id=tenant_id or "default",
        device_id=device_id,
        command=command,
        parameters=parameters,
        confirmation_token=data.get("confirmation_token"),
        observed_at=_observed_device_state(raw).get("observed_at"),
        require_confirmation=confirmation_required,
    )
    if not decision.allowed:
        return _dispatch_refusal(
            decision,
            device_id,
            command,
            parameters,
            risk_level=metadata["risk_level"],
        )

    # 5. Build adapter and execute.  Claim a durable operation before touching
    # hardware so an ACK can never be confused with observed post-command state.
    adapter = _build_adapter(raw, device)
    if adapter is None:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "firmware not supported for command execution",
                    "device_id": device_id,
                    "firmware": (
                        raw.get("firmware", "")
                        if not _is_core_device(raw)
                        else (raw.firmware or "")
                    ),
                    "read_only": True,
                }
            ),
            400,
        )

    pre_command_observation = _observed_device_state(raw)
    operation = operation_ledger.claim_operation(
        tenant_id,
        "physical_command",
        device_id,
        command,
        parameters,
        idempotency_key=idempotency_key,
    )
    operation_id = operation["operation_id"]
    if not operation.get("created", True):
        same_request = bool(
            operation.get("payload_matches")
            and operation.get("target") == device_id
            and operation.get("action") == command
        )
        if not same_request:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "idempotency key was already used for another command",
                    }
                ),
                409,
            )
        operation_result = operation.get("safe_result") or {}
        operation_reconciliation = operation.get("reconciliation_state")
        return jsonify(
            {
                "success": operation.get("ack_state") == "acknowledged",
                "duplicate": True,
                "device_id": device_id,
                "command": command,
                "operation_id": operation_id,
                "ack": {"state": operation.get("ack_state")},
                "reconciliation": {"state": operation_reconciliation},
                "phase": (
                    "verified"
                    if operation_reconciliation == "confirmed"
                    else (operation_result.get("reboot_evidence") or {}).get("phase")
                ),
                "audit": operation_result.get("audit") or {"state": "failed"},
            }
        )
    if command == "update_pool":
        try:
            store_pool_rollback_target(
                operation_id,
                tenant_id,
                device_id,
                rollback_target or {},
            )
        except PoolRollbackError as exc:
            safe_result = {
                "success": False,
                "error": "The rollback target could not be preserved; command not dispatched.",
                "reason": exc.code,
            }
            operation_ledger.update_operation(
                operation_id,
                state="dispatch_failed",
                ack_state="not_received",
                reconciliation_state="unknown",
                safe_result=safe_result,
            )
            _record_attempt(device_id, command, parameters, safe_result)
            return jsonify(safe_result), 503
    try:
        exec_result = adapter.execute_command(command, parameters)
    except Exception:
        log.exception("[device_control] execute error for %s → %s", device_id, command)
        safe_result = _safe_execution_failure()
        operation_ledger.update_operation(
            operation_id,
            state="dispatch_failed",
            ack_state="not_received",
            reconciliation_state="unknown",
            safe_result=safe_result,
        )
        _record_attempt(device_id, command, parameters, safe_result)
        return (
            jsonify(
                {
                    "success": False,
                    "error": safe_result["error"],
                    "device_id": device_id,
                    "command": command,
                    "operation_id": operation_id,
                    "ack": {"state": "not_received"},
                    "reconciliation": {"state": "unknown"},
                }
            ),
            503,
        )

    if not isinstance(exec_result, dict) or not exec_result.get("success", False):
        log.warning(
            "[device_control] device rejected %s → %s: %r",
            device_id,
            command,
            redact_command_data(exec_result),
        )
        safe_result = _safe_execution_failure()
        operation_ledger.update_operation(
            operation_id,
            state="rejected",
            ack_state="rejected",
            reconciliation_state="failed",
            safe_result=safe_result,
        )
        _record_attempt(device_id, command, parameters, safe_result)
        return (
            jsonify(
                {
                    "success": False,
                    "error": safe_result["error"],
                    "device_id": device_id,
                    "command": command,
                    "operation_id": operation_id,
                    "ack": {"state": "rejected"},
                    "reconciliation": {"state": "failed"},
                    "result": safe_result,
                }
            ),
            503,
        )

    # 6. Record restart cooldown
    if command == "restart" and _safety and exec_result.get("success"):
        _safety.record_restart(device)

    # 7. Audit the executed attempt
    public_result = redact_command_data(exec_result)
    if command in {"restart", "reboot"}:
        public_result = {
            **public_result,
            "reboot_evidence": {
                "phase": "acknowledged",
                "offline_seen": False,
                "pre_command": pre_command_observation,
            },
        }
    elif command == "update_pool":
        public_result = {
            **public_result,
            "rollback": {"state": "available"},
        }
    operation_ledger.update_operation(
        operation_id,
        state="acknowledged",
        ack_state="acknowledged",
        reconciliation_state="pending",
        safe_result=public_result,
    )
    _record_attempt(device_id, command, parameters, public_result)

    # 8. Log execution to terminal
    log.info(
        "[device_control] %s → %s: %s (success=%s)",
        device_id,
        command,
        redact_command_data(parameters),
        exec_result.get("success", False),
    )

    return jsonify(
        {
            "success": exec_result.get("success", False),
            "device_id": device_id,
            "command": command,
            "operation_id": operation_id,
            "ack": {"state": "acknowledged", "source": "device_adapter"},
            "reconciliation": {"state": "pending"},
            "result": public_result,
            "meta": metadata,
        }
    )


def _observed_device_state(raw: Any) -> Dict[str, Any]:
    """Extract only non-sensitive evidence used for command reconciliation."""
    if _is_core_device(raw):
        telemetry = getattr(raw, "current_telemetry", None) or {}
        status = getattr(raw, "status", "")
        if hasattr(status, "value"):
            status = status.value
    else:
        telemetry = (
            (raw or {}).get("current_telemetry") or (raw or {}).get("telemetry") or {}
        )
        status = (raw or {}).get("status") or ""
    observed_at = telemetry.get("timestamp") or telemetry.get("collected_at") or 0
    try:
        observed_at = int(observed_at)
    except (TypeError, ValueError):
        observed_at = 0
    uptime = telemetry.get("uptime")
    if uptime is None:
        uptime = telemetry.get("uptime_seconds")
    try:
        uptime = int(uptime) if uptime is not None else None
    except (TypeError, ValueError):
        uptime = None
    return {
        "status": str(status or "").lower(),
        "observed_at": observed_at,
        "mining_paused": telemetry.get("mining_paused"),
        "frequency": telemetry.get("frequency"),
        "voltage": telemetry.get("voltage"),
        "uptime_seconds": uptime,
    }


def _observed_pool_parameters(raw: Any) -> Optional[Dict[str, Any]]:
    """Return a comparable canonical pool payload without exposing identity.

    The returned value is used only for an in-memory digest comparison against
    the operation ledger.  Raw endpoint and worker values never enter the
    response, audit details, or persisted safe result.
    """
    if _is_core_device(raw):
        telemetry = getattr(raw, "current_telemetry", None) or {}
    else:
        telemetry = (
            (raw or {}).get("current_telemetry") or (raw or {}).get("telemetry") or {}
        )
    if not isinstance(telemetry, dict):
        return None
    pool = telemetry.get("pool") or {}
    if not isinstance(pool, dict):
        pool = {}
    candidate = {
        "stratumURL": pool.get("url") or telemetry.get("pool_url"),
        "stratumPort": pool.get("port") or telemetry.get("pool_port"),
        "stratumUser": (
            pool.get("user") or telemetry.get("pool_user") or telemetry.get("worker")
        ),
    }
    try:
        return validate_pool_configuration(candidate).to_adapter_parameters()
    except PoolConfigurationError:
        return None


def _rollback_source_operation(
    operation_id: str, tenant_id: str, device_id: str
) -> Optional[Dict[str, Any]]:
    operation = operation_ledger.get_operation(operation_id)
    if (
        not operation
        or operation.get("tenant_id") != (tenant_id or "default")
        or operation.get("kind") != "physical_command"
        or operation.get("target") != device_id
        or operation.get("action") != "update_pool"
        or operation.get("ack_state") != "acknowledged"
    ):
        return None
    return operation


def _rollback_confirmation_parameters(operation_id: str) -> Dict[str, str]:
    return {"source_operation_id": operation_id}


@device_control_bp.route(
    "/api/devices/<device_id>/commands/<operation_id>/rollback/confirmation",
    methods=["POST"],
)
@require_tenant
@role_required("member")
def issue_pool_rollback_confirmation(
    device_id: str, operation_id: str, tenant_id: str = ""
):
    """Preflight the sealed prior pool and issue a one-time rollback approval."""
    if not _rollback_source_operation(operation_id, tenant_id, device_id):
        return jsonify({"success": False, "error": "operation not found"}), 404
    data, error_response = _request_json_object()
    if error_response:
        return error_response
    phrase = "CONFIRM ROLLBACK POOL"
    if data.get("confirmation") != phrase:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Type '{phrase}' to confirm this rollback.",
                    "confirmation_phrase": phrase,
                }
            ),
            400,
        )
    try:
        target = load_pool_rollback_target(operation_id, tenant_id, device_id)
    except PoolRollbackError as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "rollback target is unavailable",
                    "reason": exc.code,
                }
            ),
            409,
        )
    pool_dry_run = run_pool_dry_run(target.parameters).to_public_dict()
    if not pool_dry_run["ready"]:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "rollback destination did not pass the read-only preflight",
                    "reason": "rollback_preflight_failed",
                    "pool_dry_run": pool_dry_run,
                }
            ),
            422,
        )
    issued = _issue_persisted_confirmation(
        tenant_id or "default",
        device_id,
        "rollback_pool",
        _rollback_confirmation_parameters(operation_id),
        now=int(time.time()),
    )
    response = jsonify(
        {
            "success": True,
            "confirmation_token": issued["confirmation_token"],
            "expires_in_seconds": CONFIRMATION_TTL_SECONDS,
            "command": "rollback_pool",
            "device_id": device_id,
            "operation_id": operation_id,
            "pool_dry_run": pool_dry_run,
        }
    )
    response.status_code = 201
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


@device_control_bp.route(
    "/api/devices/<device_id>/commands/<operation_id>/rollback", methods=["POST"]
)
@require_tenant
@role_required("member")
def execute_pool_rollback(device_id: str, operation_id: str, tenant_id: str = ""):
    """Dispatch the sealed prior pool once after fresh preflight and approval."""
    source_operation = _rollback_source_operation(operation_id, tenant_id, device_id)
    if not source_operation:
        return jsonify({"success": False, "error": "operation not found"}), 404
    data, error_response = _request_json_object()
    if error_response:
        return error_response
    idempotency_key = str(request.headers.get("Idempotency-Key") or "").strip()
    if not idempotency_key:
        return jsonify({"success": False, "error": "Idempotency-Key is required"}), 400
    if len(idempotency_key) > 128 or not all(
        char.isalnum() or char in "-_.:" for char in idempotency_key
    ):
        return jsonify({"success": False, "error": "invalid idempotency key"}), 400
    claim_payload = _rollback_confirmation_parameters(operation_id)
    existing = operation_ledger.get_by_idempotency(
        tenant_id or "default", "physical_command", idempotency_key
    )
    if existing:
        if not (
            existing.get("request_hash") == operation_ledger.payload_hash(claim_payload)
            and existing.get("target") == device_id
            and existing.get("action") == "rollback_pool"
        ):
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "idempotency key was already used for another command",
                    }
                ),
                409,
            )
        return jsonify(
            {
                "success": existing.get("ack_state") == "acknowledged",
                "duplicate": True,
                "device_id": device_id,
                "command": "rollback_pool",
                "operation_id": existing["operation_id"],
                "ack": {"state": existing.get("ack_state")},
                "reconciliation": {"state": existing.get("reconciliation_state")},
            }
        )
    if not can_execute_physical_command():
        return (
            jsonify(
                {
                    "success": False,
                    "error": "physical commands are disabled by deployment policy",
                    "reason": "deployment_policy_disabled",
                    "read_only": True,
                }
            ),
            503,
        )
    raw = _registry.get_device(device_id, tenant_id=tenant_id) if _registry else None
    if not raw:
        return jsonify({"success": False, "error": "device not found"}), 404
    device = _dict_to_device(raw)
    if not _capability_map(device, raw).get("update_pool"):
        return (
            jsonify(
                {
                    "success": False,
                    "error": "pool update is not supported by this device",
                    "read_only": True,
                }
            ),
            400,
        )
    try:
        target = load_pool_rollback_target(operation_id, tenant_id, device_id)
    except PoolRollbackError as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "rollback target is unavailable",
                    "reason": exc.code,
                }
            ),
            409,
        )
    pool_dry_run = run_pool_dry_run(target.parameters).to_public_dict()
    if not pool_dry_run["ready"]:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "rollback destination did not pass the read-only preflight",
                    "reason": "rollback_preflight_failed",
                    "pool_dry_run": pool_dry_run,
                }
            ),
            422,
        )
    if _safety:
        safety_result = _safety.validate_command(
            device, "update_pool", target.parameters
        )
        if not safety_result.allowed:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": safety_result.reason
                        or "Command blocked by safety engine",
                        "reason": "safety_policy_blocked",
                    }
                ),
                403,
            )
    decision = authorize_adapter_dispatch(
        source="human",
        tenant_id=tenant_id or "default",
        device_id=device_id,
        command="rollback_pool",
        parameters=claim_payload,
        confirmation_token=data.get("confirmation_token"),
        observed_at=_observed_device_state(raw).get("observed_at"),
        require_confirmation=True,
    )
    if not decision.allowed:
        return _dispatch_refusal(decision, device_id, "rollback_pool", claim_payload)
    adapter = _build_adapter(raw, device)
    if adapter is None:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "firmware not supported for command execution",
                    "read_only": True,
                }
            ),
            400,
        )
    operation = operation_ledger.claim_operation(
        tenant_id,
        "physical_command",
        device_id,
        "rollback_pool",
        claim_payload,
        idempotency_key=idempotency_key,
    )
    rollback_operation_id = operation["operation_id"]
    if not operation.get("created", True):
        if not (
            operation.get("payload_matches")
            and operation.get("target") == device_id
            and operation.get("action") == "rollback_pool"
        ):
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "idempotency key was already used for another command",
                    }
                ),
                409,
            )
        return jsonify(
            {
                "success": operation.get("ack_state") == "acknowledged",
                "duplicate": True,
                "device_id": device_id,
                "command": "rollback_pool",
                "operation_id": rollback_operation_id,
                "ack": {"state": operation.get("ack_state")},
                "reconciliation": {"state": operation.get("reconciliation_state")},
            }
        )
    try:
        target = claim_pool_rollback_target(
            operation_id,
            tenant_id,
            device_id,
            rollback_operation_id,
        )
    except PoolRollbackError as exc:
        safe_result = {
            "success": False,
            "error": "rollback target is unavailable",
            "reason": exc.code,
            "source_operation_id": operation_id,
        }
        operation_ledger.update_operation(
            rollback_operation_id,
            state="dispatch_failed",
            ack_state="not_received",
            reconciliation_state="unknown",
            safe_result=safe_result,
        )
        return jsonify(safe_result), 409
    try:
        exec_result = adapter.execute_command("update_pool", target.parameters)
    except Exception:
        log.exception("[device_control] rollback dispatch failed for %s", device_id)
        safe_result = {
            "success": False,
            "error": "The device rollback outcome is unknown; reconcile before any action.",
            "source_operation_id": operation_id,
        }
        operation_ledger.update_operation(
            rollback_operation_id,
            state="dispatch_failed",
            ack_state="not_received",
            reconciliation_state="unknown",
            safe_result=safe_result,
        )
        _record_attempt(device_id, "rollback_pool", claim_payload, safe_result)
        return jsonify(safe_result), 503
    if not isinstance(exec_result, dict) or not exec_result.get("success", False):
        safe_result = {
            "success": False,
            "error": "The device did not accept the rollback.",
            "source_operation_id": operation_id,
        }
        operation_ledger.update_operation(
            rollback_operation_id,
            state="rejected",
            ack_state="rejected",
            reconciliation_state="failed",
            safe_result=safe_result,
        )
        _record_attempt(device_id, "rollback_pool", claim_payload, safe_result)
        return jsonify(safe_result), 503
    safe_result = {
        "success": True,
        "source_operation_id": operation_id,
        "expected_pool_hash": target.target_hash,
        "rollback": {"state": "acknowledged"},
    }
    operation_ledger.update_operation(
        rollback_operation_id,
        state="acknowledged",
        ack_state="acknowledged",
        reconciliation_state="pending",
        safe_result=safe_result,
    )
    _record_attempt(device_id, "rollback_pool", claim_payload, safe_result)
    return jsonify(
        {
            "success": True,
            "device_id": device_id,
            "command": "rollback_pool",
            "operation_id": rollback_operation_id,
            "source_operation_id": operation_id,
            "ack": {"state": "acknowledged", "source": "device_adapter"},
            "reconciliation": {"state": "pending"},
            "rollback": {"state": "acknowledged"},
        }
    )


@device_control_bp.route(
    "/api/devices/<device_id>/commands/<operation_id>", methods=["GET"]
)
@require_tenant
@role_required("viewer")
def reconcile_device_command(device_id: str, operation_id: str, tenant_id: str = ""):
    """Reconcile an adapter ACK with fresh, observed device telemetry.

    This endpoint is read-only and never retries the command. Unsupported
    observations remain explicit ``unknown`` instead of becoming success.
    """
    operation = operation_ledger.get_operation(operation_id)
    if (
        not operation
        or operation.get("tenant_id") != (tenant_id or "default")
        or operation.get("kind") != "physical_command"
        or operation.get("target") != device_id
    ):
        return jsonify({"success": False, "error": "operation not found"}), 404

    if operation.get("reconciliation_state") == "confirmed":
        evidence = operation.get("safe_result") or {}
        audit_evidence = evidence.get("audit") or {"state": "failed"}
        return jsonify(
            {
                "success": True,
                "operation_id": operation_id,
                "ack": {"state": operation.get("ack_state")},
                "reconciliation": {
                    "state": "confirmed",
                    "reason": evidence.get("reason", "physical state verified"),
                },
                "observed": evidence.get("observed") or {},
                "phase": "verified",
                "audit": audit_evidence,
            }
        )

    raw = _registry.get_device(device_id, tenant_id=tenant_id) if _registry else None
    observed = (
        _observed_device_state(raw)
        if raw
        else {
            "status": "offline",
            "observed_at": 0,
            "mining_paused": None,
            "frequency": None,
            "voltage": None,
        }
    )
    ack_at = int(operation.get("ack_at") or 0)
    fresh = bool(observed["observed_at"] and observed["observed_at"] > ack_at)
    try:
        timeout_seconds = max(
            10, int(os.environ.get("COMMAND_RECONCILIATION_TIMEOUT_SECONDS", "120"))
        )
    except (TypeError, ValueError):
        timeout_seconds = 120
    timed_out = bool(ack_at and int(time.time()) - ack_at > timeout_seconds)
    command = operation.get("action")
    safe_result = operation.get("safe_result") or {}
    reboot_evidence = safe_result.get("reboot_evidence") or {}
    pre_command = reboot_evidence.get("pre_command") or {}
    offline_seen = bool(reboot_evidence.get("offline_seen"))
    reconciliation = "pending"
    reason = "waiting for fresh telemetry"

    if operation.get("ack_state") != "acknowledged":
        reconciliation = operation.get("reconciliation_state") or "unknown"
        reason = "command was not acknowledged"
    elif not raw:
        reconciliation = "unknown" if timed_out else "pending"
        reason = "device registry unavailable; offline transition not proven"
    elif command in {"restart", "reboot"} and observed["status"] == "offline" and fresh:
        # Going offline is expected during a reboot. Persist the transition so
        # a later online sample cannot be mistaken for proof unless this phase
        # was independently observed by CYPHER65.
        offline_seen = True
        reconciliation = "unknown" if timed_out else "pending"
        reason = (
            "reconciliation timed out while device remained offline"
            if timed_out
            else "reboot offline transition observed; waiting for reconnection"
        )
    elif command in {"restart", "reboot"} and observed["status"] == "offline":
        reconciliation = "unknown" if timed_out else "pending"
        reason = (
            "reconciliation timed out without a fresh offline observation"
            if timed_out
            else "offline status lacks post-dispatch timestamp evidence"
        )
    elif observed["status"] == "offline":
        reconciliation = "unknown"
        reason = "device offline after dispatch"
    elif fresh and command == "pause" and observed["mining_paused"] is True:
        reconciliation, reason = "confirmed", "fresh telemetry reports paused"
    elif fresh and command == "resume" and observed["mining_paused"] is False:
        reconciliation, reason = "confirmed", "fresh telemetry reports resumed"
    elif fresh and command in {"restart", "reboot"} and observed["status"] == "online":
        before_uptime = pre_command.get("uptime_seconds")
        after_uptime = observed.get("uptime_seconds")
        uptime_reset = bool(
            offline_seen
            and isinstance(before_uptime, int)
            and before_uptime > 0
            and isinstance(after_uptime, int)
            and 0 <= after_uptime < before_uptime
        )
        if not offline_seen:
            reconciliation, reason = (
                "pending",
                "fresh online telemetry received but offline transition was not observed",
            )
        elif not uptime_reset:
            reconciliation, reason = (
                "pending" if not timed_out else "unknown",
                "device reconnected but uptime reset is not yet verified",
            )
        else:
            reconciliation, reason = (
                "confirmed",
                "offline transition, reconnection and uptime reset verified",
            )
    elif fresh and command in {"pause", "resume", "restart", "reboot"}:
        reconciliation, reason = "failed", "fresh telemetry contradicts expected state"
    elif command in {"update_pool", "rollback_pool"} and fresh:
        observed_pool = _observed_pool_parameters(raw)
        expected_pool_hash = (
            operation.get("request_hash")
            if command == "update_pool"
            else safe_result.get("expected_pool_hash")
        )
        if observed_pool is None:
            reconciliation, reason = (
                "unknown",
                "fresh telemetry exposes no comparable pool configuration",
            )
        elif (
            expected_pool_hash
            and operation_ledger.payload_hash(observed_pool) == expected_pool_hash
        ):
            reconciliation, reason = (
                "confirmed",
                (
                    "fresh telemetry matches the preserved rollback target"
                    if command == "rollback_pool"
                    else "fresh telemetry matches the requested pool configuration"
                ),
            )
        else:
            reconciliation, reason = (
                "failed",
                "fresh telemetry reports a different pool configuration",
            )
    elif fresh:
        reconciliation, reason = "unknown", "firmware exposes no comparable state"
    elif timed_out:
        reconciliation, reason = (
            "unknown",
            "reconciliation timed out without fresh telemetry",
        )

    state = (
        "reconciled"
        if reconciliation == "confirmed"
        else ("reconciliation_failed" if reconciliation == "failed" else "acknowledged")
    )
    audit_id = log_audit(
        tenant_id or "default",
        "device.command.reconciliation",
        target=device_id,
        details={
            "operation_id": operation_id,
            "command": command,
            "ack_state": operation.get("ack_state"),
            "reconciliation_state": reconciliation,
            "reason": reason,
            "observed": observed,
        },
    )
    audit_evidence = {
        "state": "recorded" if audit_id is not None else "failed",
        "operation_id": operation_id,
    }
    if audit_id is not None:
        audit_evidence["id"] = audit_id
    result_evidence = {
        "reason": reason,
        "observed": observed,
        "audit": audit_evidence,
    }
    if command == "rollback_pool":
        result_evidence.update(
            {
                "source_operation_id": safe_result.get("source_operation_id"),
                "expected_pool_hash": safe_result.get("expected_pool_hash"),
                "rollback": {"state": reconciliation},
            }
        )
    if command in {"restart", "reboot"}:
        result_evidence["reboot_evidence"] = {
            "phase": (
                "verified"
                if reconciliation == "confirmed"
                else (
                    "offline"
                    if offline_seen and observed["status"] == "offline"
                    else "reconnecting"
                )
            ),
            "offline_seen": offline_seen,
            "pre_command": pre_command,
            "post_command": observed if observed["status"] == "online" else None,
        }
    updated = operation_ledger.update_operation(
        operation_id,
        state=state,
        reconciliation_state=reconciliation,
        safe_result=result_evidence,
    )
    _record_attempt(
        device_id,
        str(command or ""),
        {},
        {
            "operation_id": operation_id,
            "ack_state": operation.get("ack_state"),
            "reconciliation_state": reconciliation,
            "reason": reason,
        },
    )
    return jsonify(
        {
            "success": reconciliation == "confirmed",
            "operation_id": operation_id,
            "ack": {"state": updated.get("ack_state")},
            "reconciliation": {"state": reconciliation, "reason": reason},
            "observed": observed,
            "phase": result_evidence.get("reboot_evidence", {}).get("phase"),
            "audit": audit_evidence,
        }
    )


@device_control_bp.route("/api/devices/<device_id>/test", methods=["POST"])
@require_tenant
@role_required("member")
def test_device_command(device_id: str, tenant_id: str = ""):
    """Simulate a command on a device for UI testing (tenant-scoped).
    Does NOT contact real hardware. Returns simulated success response.

    JSON body:
      { "command": "restart|identify|pause|resume" }

    Use this to test the remote control UI buttons without real hardware.
    """
    if _registry is None:
        return jsonify({"success": False, "error": "registry not initialized"}), 500

    raw = _registry.get_device(device_id, tenant_id=tenant_id)
    if not raw:
        return jsonify({"success": False, "error": "device not found"}), 404

    data, error_response = _request_json_object()
    if error_response:
        return error_response

    command_value = data.get("command") or ""
    if not isinstance(command_value, str):
        return jsonify({"success": False, "error": "command must be a string"}), 400
    command = command_value.strip().lower()

    if not command:
        return jsonify({"success": False, "error": "command is required"}), 400

    if command not in COMMAND_META:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"unknown command: {command}",
                    "supported_commands": list(COMMAND_META.keys()),
                }
            ),
            400,
        )

    log.info("[device_control] SIMULATED %s → %s (test mode)", device_id, command)

    simulated_results = {
        "restart": {
            "success": True,
            "simulated": True,
            "note": "SIMULATED: device restart acknowledged (test mode)",
            "status_code": 200,
        },
        "identify": {
            "success": True,
            "simulated": True,
            "note": "SIMULATED: device identify blink triggered (test mode)",
            "status_code": 200,
        },
        "pause": {
            "success": True,
            "simulated": True,
            "note": "SIMULATED: mining paused (test mode)",
            "status_code": 200,
        },
        "resume": {
            "success": True,
            "simulated": True,
            "note": "SIMULATED: mining resumed (test mode)",
            "status_code": 200,
        },
    }

    return jsonify(
        {
            "success": True,
            "device_id": device_id,
            "command": command,
            "simulated": True,
            "result": simulated_results.get(command),
            "meta": COMMAND_META.get(command),
            "test_mode": True,
        }
    )


@device_control_bp.route("/api/devices/<device_id>/capabilities", methods=["GET"])
@require_tenant
@role_required("viewer")
def get_device_capabilities(device_id: str, tenant_id: str = ""):
    """Get supported commands and their metadata for a device (tenant-scoped).
    Returns both raw capabilities and enriched command list with metadata.
    Used by the UI to render only supported command buttons."""
    if _registry is None:
        return jsonify({"success": False, "error": "registry not initialized"}), 500

    raw = _registry.get_device(device_id, tenant_id=tenant_id)
    if not raw:
        return jsonify({"success": False, "error": "device not found"}), 404

    device = _dict_to_device(raw)
    caps = _capability_map(device, raw)

    # Build enriched command list
    commands = []
    for cmd_key, cmd_meta in COMMAND_META.items():
        cap_key = {
            "restart": "restart",
            "identify": "identify",
            "pause": "pause",
            "resume": "resume",
        }.get(cmd_key, cmd_key)
        supported = caps.get(cap_key, False)
        commands.append(
            {
                "command": cmd_key,
                "supported": supported,
                **cmd_meta,
            }
        )

    return jsonify(
        {
            "device_id": device_id,
            "raw_capabilities": caps,
            "commands": commands,
            "read_only": not any(c["supported"] for c in commands),
        }
    )
