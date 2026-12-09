"""
CYPHER65 // Fleet alerts
========================
Model-aware alerts for the SHA-256 fleet (Bitaxe/NerdQAxe family and
cgminer-class ASICs), fed by the same registry rows the Fleet screens show.

The generic AlertEngine evaluates the core diagnostics registry, which never
receives agent-pushed miners, so an overheating machine produced no alert.
This evaluator reads each fleet device's latest trusted telemetry and status,
uses thresholds that match the hardware family, and scopes every alert to the
device's tenant. Readings are evidence only: a missing sensor never fires and
never becomes a zero.
"""

import logging
import sqlite3
import time
from typing import Dict, Iterable, List, Optional, Set, Tuple

from core.alerts.alert_engine import Alert

log = logging.getLogger("cypher65.alerts.fleet")

# (warn_above, crit_above) in °C per family and sensor.
THERMAL_LIMITS = {
    "bitaxe": {"temperature": (70.0, 75.0), "vr_temperature": (90.0, 100.0)},
    "asic": {"temperature": (85.0, 95.0)},
    # Model not reported: keep the conservative generic limit.
    "unknown": {"temperature": (80.0, 90.0)},
}
LOW_HASHRATE_RATIO = 0.85
REJECT_RATE_WARN_PCT = 3.0
REJECT_MIN_SHARES = 50
COOLDOWN_SECONDS = 300

_BITAXE_HINTS = (
    "bitaxe",
    "gamma",
    "supra",
    "ultra",
    "nerd",
    "axe",
    "esp-miner",
    "lucky",
)

Signature = Tuple[str, str, str]  # (tenant_id, device_id, category)


def fleet_family(device: dict) -> str:
    """'bitaxe' for ESP-Miner class boards, 'asic' for other identified
    miners, 'unknown' when neither model nor type was reported."""
    kind = str(device.get("type") or "").lower()
    if kind == "bitaxe":
        return "bitaxe"
    model = str(device.get("model") or "").lower()
    if any(h in model for h in _BITAXE_HINTS):
        return "bitaxe"
    if not model and not kind:
        return "unknown"
    return "asic"


def _num(value) -> Optional[float]:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number and abs(number) != float("inf") else None


def _first(tel: dict, *keys) -> Optional[float]:
    for key in keys:
        number = _num(tel.get(key))
        if number is not None:
            return number
    return None


class FleetAlertEvaluator:
    """Stateful only for cooldowns; safe to call every poll cycle."""

    def __init__(self, cooldown_seconds: int = COOLDOWN_SECONDS):
        self.cooldown_seconds = cooldown_seconds
        self._last_fired: Dict[Signature, int] = {}

    def evaluate(
        self, devices: Iterable[dict], now: Optional[int] = None
    ) -> Tuple[List[Alert], Set[Signature]]:
        """Return (new alerts, signatures whose condition no longer holds)."""
        now = int(now if now is not None else time.time())
        alerts: List[Alert] = []
        active: Set[Signature] = set()
        seen: Set[Tuple[str, str]] = set()
        for device in devices:
            tenant = str(device.get("tenant_id") or "default")
            did = str(device.get("id") or "")
            if not did:
                continue
            seen.add((tenant, did))
            for category, severity, message, meta in self._conditions(device):
                sig = (tenant, did, category)
                active.add(sig)
                last = self._last_fired.get(sig)
                if last is not None and now - last < self.cooldown_seconds:
                    continue
                self._last_fired[sig] = now
                alerts.append(
                    Alert(
                        ts=now,
                        severity=severity,
                        category=category,
                        message=message,
                        device_id=did,
                        alert_type="fleet",
                        meta=meta,
                        tenant_id=tenant,
                    )
                )
        cleared = {
            sig
            for sig in list(self._last_fired)
            if sig not in active and (sig[0], sig[1]) in seen
        }
        for sig in cleared:
            self._last_fired.pop(sig, None)
        return alerts, cleared

    @staticmethod
    def _conditions(device: dict):
        name = str(device.get("name") or device.get("hostname") or device.get("id"))
        status = str(device.get("status") or "").upper()
        family = fleet_family(device)
        model = str(device.get("model") or "")
        base = {"model": model, "family": family}
        if status == "OFFLINE":
            # A machine that never sent telemetry is not an outage (agent
            # registration alone sets last_seen): without this, every new
            # agent install fired one CRIT per device before its first sample.
            if not device.get("telemetry"):
                return
            yield "device_offline", "CRIT", f"{name} sem resposta", dict(base)
            return
        if status == "STALE":
            yield (
                "telemetry_stale",
                "WARN",
                f"{name} sem leitura nova (dado antigo)",
                dict(base),
            )
            return
        tel = device.get("telemetry") or {}
        if not isinstance(tel, dict) or not tel:
            return
        limits = THERMAL_LIMITS[family]
        sensors = {
            "temperature": _first(tel, "temperature", "temp_asic", "chip_temp"),
            "vr_temperature": _first(tel, "temp_vreg", "vr_temp"),
        }
        labels = {"temperature": "ASIC", "vr_temperature": "regulador (VR)"}
        for category, (warn, crit) in limits.items():
            value = sensors.get(category)
            if value is None or value <= warn:
                continue
            severity = "CRIT" if value > crit else "WARN"
            limit = crit if severity == "CRIT" else warn
            yield (
                category,
                severity,
                f"{name}: temperatura do {labels[category]} {value:.1f} °C acima de {limit:.0f} °C",
                {**base, "metric": category, "value": value, "threshold": limit},
            )
        hashrate = _num(tel.get("hashrate_hs"))
        expected = _num(tel.get("expected_hashrate"))
        if hashrate is not None and status != "PAUSED":
            if hashrate == 0:
                yield (
                    "hashrate_drop",
                    "CRIT",
                    f"{name} sem hashrate",
                    {**base, "metric": "hashrate_hs", "value": 0},
                )
            elif expected and expected > 0 and hashrate < LOW_HASHRATE_RATIO * expected:
                pct = (1 - hashrate / expected) * 100
                yield (
                    "hashrate_drop",
                    "WARN",
                    f"{name}: hashrate {pct:.0f}% abaixo do esperado",
                    {
                        **base,
                        "metric": "hashrate_hs",
                        "value": hashrate,
                        "expected": expected,
                    },
                )
        accepted = _num(tel.get("shares_accepted"))
        rejected = _num(tel.get("shares_rejected"))
        if accepted is not None and rejected is not None:
            total = accepted + rejected
            if total >= REJECT_MIN_SHARES:
                rate = rejected / total * 100
                if rate > REJECT_RATE_WARN_PCT:
                    yield (
                        "reject_rate",
                        "WARN",
                        f"{name}: {rate:.1f}% de shares rejeitadas",
                        {**base, "metric": "reject_rate", "value": round(rate, 2)},
                    )


def resolve_cleared_fleet_alerts(db_path: str, cleared: Iterable[Signature]) -> int:
    """Mark fleet alerts inactive once their condition stopped holding."""
    cleared = list(cleared)
    if not cleared:
        return 0
    changed = 0
    try:
        conn = sqlite3.connect(db_path)
        for tenant, did, category in cleared:
            cur = conn.execute(
                "UPDATE alerts SET active=0 WHERE active=1 AND alert_type='fleet' "
                "AND tenant_id=? AND device_id=? AND category=?",
                (tenant, did, category),
            )
            changed += cur.rowcount or 0
        conn.commit()
        conn.close()
    except Exception as e:
        log.warning("[fleet_alerts] resolve error: %s", e)
    return changed
