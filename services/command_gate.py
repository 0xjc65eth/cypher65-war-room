"""One dispatch gate for human and autonomous physical commands.

Both callers must use ``authorize_adapter_dispatch`` before any adapter or
connector side effect. A missing confirmation, a sample outside the window,
or an audit write that fails all refuse. The two deployment flags stay
default deny.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import time
from dataclasses import dataclass
from typing import Callable, Optional

from services.command_confirmation import consume_confirmation
from services.safety_policy import (
    can_execute_autonomous_command,
    can_execute_physical_command,
)


@dataclass(frozen=True)
class DispatchAuthorization:
    allowed: bool
    code: str = ""


def coerce_observed_at(value: object) -> int:
    try:
        observed = int(value)
    except (TypeError, ValueError):
        return 0
    if observed < 0:
        return 0
    return observed


def observed_at_from_device(device: object) -> int:
    """Return the measurement time carried by a device sample.

    Heartbeats and ``last_seen`` are presence, not a sample, and are ignored.
    """

    if isinstance(device, dict):
        telemetry = device.get("current_telemetry") or device.get("telemetry") or {}
    else:
        telemetry = getattr(device, "current_telemetry", None) or {}
    if not isinstance(telemetry, dict):
        return 0
    for key in ("timestamp", "collected_at", "ts"):
        if telemetry.get(key):
            return coerce_observed_at(telemetry.get(key))
    return 0


def sample_max_age_seconds() -> int:
    try:
        max_age = int(os.environ.get("COMMAND_SAMPLE_MAX_AGE_SECONDS", "120"))
    except (TypeError, ValueError):
        max_age = 120
    return max(10, min(max_age, 600))


def sample_is_fresh(observed_at: object, now: Optional[int] = None) -> bool:
    observed = coerce_observed_at(observed_at)
    current = int(time.time() if now is None else now)
    if not observed or observed > current + 30:
        return False
    return current - observed <= sample_max_age_seconds()


def _db_path() -> str:
    return os.environ.get("DB_PATH", "data/war_room.sqlite")


def _parameters_hash(parameters: dict) -> str:
    canonical = json.dumps(
        parameters, sort_keys=True, separators=(",", ":"), ensure_ascii=True
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def record_dispatch_audit(
    *,
    source: str,
    tenant_id: str,
    device_id: str,
    command: str,
    parameters: Optional[dict] = None,
    observed_at: int,
    now: Optional[int] = None,
) -> None:
    """Persist the authorization. Raises when the write does not commit.

    Parameters are stored only as a digest. Tokens are never written.
    """

    payload = parameters or {}
    if not isinstance(payload, dict):
        raise ValueError("parameters must be an object")
    recorded_at = int(time.time() if now is None else now)
    connection = sqlite3.connect(_db_path(), timeout=3)
    try:
        connection.execute("PRAGMA busy_timeout=3000")
        connection.execute(
            """CREATE TABLE IF NOT EXISTS command_dispatch_audit (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts INTEGER NOT NULL,
                source TEXT NOT NULL,
                tenant_id TEXT NOT NULL,
                device_id TEXT NOT NULL,
                command TEXT NOT NULL,
                parameters_hash TEXT NOT NULL,
                observed_at INTEGER NOT NULL
            )"""
        )
        connection.execute(
            """INSERT INTO command_dispatch_audit
            (ts, source, tenant_id, device_id, command, parameters_hash, observed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                recorded_at,
                source,
                tenant_id or "default",
                device_id,
                str(command or "").strip().lower(),
                _parameters_hash(payload),
                int(observed_at),
            ),
        )
        connection.commit()
    finally:
        connection.close()


def authorize_adapter_dispatch(
    *,
    source: str,
    tenant_id: str,
    device_id: str,
    command: str,
    parameters: Optional[dict] = None,
    confirmation_token: object = None,
    observed_at: object = None,
    require_confirmation: bool = True,
    now: Optional[int] = None,
    audit: Optional[Callable[..., None]] = None,
) -> DispatchAuthorization:
    """Authorize one physical dispatch. Callers must not touch hardware on False.

    ``source`` is ``human`` or ``automation``. Automation also requires
    ``ENABLE_AUTONOMOUS_COMMANDS``. Both sources require
    ``ENABLE_PHYSICAL_COMMANDS``.
    """

    if source == "automation" and not can_execute_autonomous_command():
        return DispatchAuthorization(False, "AUTONOMOUS_COMMANDS_DISABLED")
    if not can_execute_physical_command():
        return DispatchAuthorization(False, "PHYSICAL_COMMANDS_DISABLED")

    normalized = parameters or {}
    if not isinstance(normalized, dict):
        return DispatchAuthorization(False, "CONFIRMATION_REJECTED")
    if require_confirmation and (
        not isinstance(confirmation_token, str) or not confirmation_token.strip()
    ):
        return DispatchAuthorization(False, "CONFIRMATION_REQUIRED")
    if not sample_is_fresh(observed_at, now=now):
        return DispatchAuthorization(False, "SAMPLE_STALE")
    if require_confirmation and not consume_confirmation(
        confirmation_token,
        tenant_id,
        device_id,
        command,
        normalized,
        now=now,
    ):
        return DispatchAuthorization(False, "CONFIRMATION_REJECTED")

    writer = audit or record_dispatch_audit
    try:
        writer(
            source=source,
            tenant_id=tenant_id or "default",
            device_id=device_id,
            command=command,
            parameters=normalized,
            observed_at=coerce_observed_at(observed_at),
            now=now,
        )
    except Exception:
        return DispatchAuthorization(False, "AUDIT_FAILED")
    return DispatchAuthorization(True, "")
