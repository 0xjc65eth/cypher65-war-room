"""Prometheus text exposition (format 0.0.4) for operator scraping (V2 · E1.3).

Pure, stdlib-only renderer: callers gather the inputs, this module formats
them. Honest-telemetry rule for metrics: a value that is unknown is OMITTED
(no sample line), never exported as 0. A Prometheus ``absent()`` alert can
then distinguish "no data" from "zero".
"""

import math

CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8"

_PREFIX = "cypher65_"


def _fmt(value) -> str:
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, int):
        return str(value)
    return repr(float(value))


def _is_number(value) -> bool:
    if isinstance(value, bool):
        return True
    if isinstance(value, (int, float)):
        return not (
            isinstance(value, float) and (math.isnan(value) or math.isinf(value))
        )
    return False


def _escape_label(value: str) -> str:
    return str(value).replace("\\", "\\\\").replace("\n", "\\n").replace('"', '\\"')


def render(metrics) -> str:
    """Render ``[(name, type, help, value_or_None, labels_or_None), ...]``.

    Metrics whose value is None (unknown) keep their HELP/TYPE header but get
    no sample, so scrapers see the series as absent.
    """
    lines = []
    seen = set()
    for name, mtype, help_text, value, labels in metrics:
        full = _PREFIX + name
        if full not in seen:
            lines.append(f"# HELP {full} {help_text}")
            lines.append(f"# TYPE {full} {mtype}")
            seen.add(full)
        if value is None or not _is_number(value):
            continue
        label_str = ""
        if labels:
            inner = ",".join(
                f'{k}="{_escape_label(v)}"' for k, v in sorted(labels.items())
            )
            label_str = "{" + inner + "}"
        lines.append(f"{full}{label_str} {_fmt(value)}")
    return "\n".join(lines) + "\n"


def collect(
    *,
    now,
    last_poll_ts,
    stale_after_s,
    errors_24h=None,
    degradations_24h=None,
    degradations_since_boot=None,
    sli_summary=None,
):
    """Build the metric list from already-gathered process state."""
    age = (now - int(last_poll_ts)) if last_poll_ts else None
    stale = (age > stale_after_s) if age is not None else None
    metrics = [
        (
            "snapshot_age_seconds",
            "gauge",
            "Seconds since the last completed poll (absent before the first poll).",
            age,
            None,
        ),
        (
            "snapshot_stale",
            "gauge",
            "1 when the last poll is older than stale_after_seconds (absent before the first poll).",
            stale,
            None,
        ),
        (
            "snapshot_stale_after_seconds",
            "gauge",
            "Staleness threshold (3 x POLL_INTERVAL).",
            stale_after_s,
            None,
        ),
        (
            "errors_24h",
            "gauge",
            "ERROR log events recorded in the last 24h (local error_metrics table).",
            errors_24h,
            None,
        ),
        (
            "degradations_24h",
            "gauge",
            "WARNING/degradation events recorded in the last 24h.",
            degradations_24h,
            None,
        ),
        (
            "degradations_since_boot_total",
            "counter",
            "WARNING/degradation events since process start.",
            degradations_since_boot,
            None,
        ),
    ]
    for kind, data in (sli_summary or {}).items():
        if not isinstance(data, dict) or "target" not in data:
            continue
        metrics.append(
            (
                "sli_value",
                "gauge",
                "Data-completeness SLI value over the breach window (absent when unknown).",
                data.get("value"),
                {"sli": kind},
            )
        )
        metrics.append(
            (
                "sli_target",
                "gauge",
                "Data-completeness SLI target.",
                data.get("target"),
                {"sli": kind},
            )
        )
    return metrics
