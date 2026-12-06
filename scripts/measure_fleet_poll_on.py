#!/usr/bin/env python3
"""Poll-on fleet diagnostic. Not a product ceiling and not an SLO.

The poll-off numbers come from scripts/measure_fleet_scale.py. That script
does not import app.py and does not start workers, so its p95 is not a
poll-on baseline. This harness times app._poll_axe_fleet on a synthetic
agent-managed fleet. Those devices are skipped. No miner socket is opened.

Example::

    python scripts/measure_fleet_poll_on.py --samples 5 --warmups 1
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

POLL_OFF_SCRIPT = "scripts/measure_fleet_scale.py"
POLL_OFF_EVIDENCE = "docs/evidence/fleet-scale-606/run-3.json"
CEILING_PHRASES = (
    "production-ready",
    "slo approved",
    "supports 500",
    "supports 100",
)


def _load_scale():
    path = ROOT / POLL_OFF_SCRIPT
    spec = importlib.util.spec_from_file_location("measure_fleet_scale", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _summary_case(case: dict) -> dict:
    load = case["load"]
    latency = case["latency"]
    return {
        "agent_managed_devices": load["agent_managed_devices"],
        "telemetry_mode": load["telemetry_mode"],
        "n": latency["n"],
        "p50_ms": latency["p50_ms"],
        "p95_ms": latency["p95_ms"],
        "p99_ms": latency["p99_ms"],
        "percentile_method": latency["percentile_method"],
    }


def _recorded_poll_off() -> dict:
    payload = json.loads((ROOT / POLL_OFF_EVIDENCE).read_text(encoding="utf-8"))
    return {
        "path": POLL_OFF_EVIDENCE,
        "git_head": payload["source"]["git_head"],
        "python": payload["environment"]["python"],
        "latency_scope": payload["method"]["latency_scope"],
        "cases": [_summary_case(case) for case in payload["cases"]],
        "note": (
            "Previously recorded poll-off diagnostic. "
            "It is not a poll-on baseline and not a product ceiling."
        ),
    }


def _this_run_poll_off(samples: int, warmups: int) -> dict:
    command = [
        sys.executable,
        str(ROOT / POLL_OFF_SCRIPT),
        "--devices",
        "100",
        "500",
        "--modes",
        "fresh",
        "--samples",
        str(samples),
        "--warmups",
        str(warmups),
        "--memory-samples",
        "1",
    ]
    safe_env = {
        key: os.environ[key]
        for key in ("PATH", "LANG", "LC_ALL", "TMPDIR", "SYSTEMROOT")
        if key in os.environ
    }
    safe_env["PYTHON_DOTENV_DISABLED"] = "1"
    worker = subprocess.run(
        command,
        cwd=ROOT,
        env=safe_env,
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )
    if worker.returncode != 0:
        detail = (worker.stdout or worker.stderr)[-500:]
        raise RuntimeError(f"poll-off diagnostic failed: {detail}")
    payload = json.loads(worker.stdout)
    return {
        "script": POLL_OFF_SCRIPT,
        "imports_app": False,
        "starts_workers": False,
        "latency_scope": payload["method"]["latency_scope"],
        "cases": [_summary_case(case) for case in payload["cases"]],
        "note": (
            "Same-machine poll-off rerun with a short fresh-only sample. "
            "It does not replace the recorded n=25 diagnostic. This script "
            "does not import app.py and does not start workers. Its p95 "
            "is not a poll-on baseline."
        ),
    }


def _run_poll_on(count: int, samples: int, warmups: int) -> dict:
    scale = _load_scale()
    with tempfile.TemporaryDirectory(prefix="cypher65-poll-on-") as scratch:
        db_path = str(Path(scratch) / "fleet.sqlite3")
        os.environ["DB_PATH"] = db_path
        os.environ["SECRET_KEY"] = "poll-on-diagnostic-secret-0123456789"
        os.environ["API_KEY"] = "poll-on-diagnostic-api-key-0123456789"
        os.environ["PYTHON_DOTENV_DISABLED"] = "1"
        os.environ["ENABLE_PHYSICAL_COMMANDS"] = "0"
        os.environ["ENABLE_AUTONOMOUS_COMMANDS"] = "0"
        import sqlite3

        from axe_fleet.registry import DeviceRegistry

        def connect():
            connection = sqlite3.connect(db_path)
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute("PRAGMA synchronous=NORMAL")
            connection.execute("PRAGMA busy_timeout=3000")
            return connection

        registry = DeviceRegistry(connect)
        registry.ensure_tables()
        scale.seed_workload(registry, count, "fresh", int(time.time()))
        import app as war

        connector_calls = []

        def refuse_connector(*_args, **_kwargs):
            connector_calls.append("poll_device")
            raise scale.MeasurementError("poll reached a device connector")

        war._axe_registry.poll_device = refuse_connector
        with scale.deny_network() as attempts:

            def once() -> float:
                before = time.perf_counter_ns()
                war._poll_axe_fleet(int(time.time()))
                return (time.perf_counter_ns() - before) / 1_000_000

            for _ in range(warmups):
                once()
            latencies = [once() for _ in range(samples)]
            scale._check(not attempts, "transport guard was called")
        scale._check(not connector_calls, "agent-managed poll reached a connector")
        listed = war._axe_registry.list_devices()
        scale._check(len(listed) >= count, "seeded devices missing after poll")
        return {
            "kind": "poll_on_diagnostic_not_a_product_ceiling",
            "poll": "app._poll_axe_fleet",
            "agent_managed_devices": count,
            "devices_listed": len(listed),
            "connector_calls": 0,
            "outbound_transport_attempts": 0,
            "warmups": warmups,
            "latency": scale.summarize_latencies(latencies),
            "note": (
                "Poll is on. Agent-managed devices are skipped, so no miner "
                "socket is opened. This number is not the poll-off summary "
                "p95 and not a product ceiling."
            ),
        }


def build_report(poll_off_recorded, poll_off_this_run, poll_on_cases, suite) -> dict:
    """Separate poll-on timings from the poll-off baseline. No ceiling."""
    report = {
        "issue": 910,
        "status": "diagnostic_only_not_a_product_ceiling",
        "product_ceiling": None,
        "approved_thresholds": None,
        "suite": suite,
        "poll_off": {
            "script": POLL_OFF_SCRIPT,
            "note": (
                "scripts/measure_fleet_scale.py does not import app.py and "
                "does not start workers. Its p95 is not a poll-on baseline."
            ),
            "recorded_evidence": poll_off_recorded,
            "this_run": poll_off_this_run,
        },
        "poll_on": {
            "script": "scripts/measure_fleet_poll_on.py",
            "poll": "app._poll_axe_fleet",
            "cases": poll_on_cases,
            "note": (
                "Poll-on timings for 100 and 500 synthetic agent-managed "
                "devices. Not comparable as a replacement for the poll-off "
                "summary p95. Not a product ceiling."
            ),
        },
    }
    _reject_ceiling_language(report)
    return report


def _reject_ceiling_language(report: dict) -> None:
    if report.get("product_ceiling") is not None:
        raise RuntimeError("product ceiling must stay unset")
    if report.get("approved_thresholds") is not None:
        raise RuntimeError("approved thresholds must stay unset")
    text = json.dumps(report).lower()
    for phrase in CEILING_PHRASES:
        if phrase in text:
            raise RuntimeError(f"ceiling language: {phrase}")
    poll_off = report["poll_off"]["script"]
    poll_on = report["poll_on"]["script"]
    if poll_off == poll_on:
        raise RuntimeError("poll-on must not reuse the poll-off script")
    if "not a poll-on baseline" not in report["poll_off"]["note"]:
        raise RuntimeError("poll-off note must stay distinct")


def render_markdown(report: dict) -> str:
    """Short Portuguese report. The two measurements stay in separate sections."""
    lines = [
        "# Baseline de frota — diagnóstico, sem teto",
        "",
        "Isto não declara capacidade de produto, SLO, nem produção pronta.",
        "",
        "## Sem poll",
        "",
        report["poll_off"]["note"],
        "",
        "Evidência já registrada "
        f"(`{report['poll_off']['recorded_evidence']['path']}`), "
        "não remedida neste processo:",
        "",
        "| devices | modo | n | p95 ms |",
        "| --- | --- | --- | --- |",
    ]
    for case in report["poll_off"]["recorded_evidence"]["cases"]:
        lines.append(
            f"| {case['agent_managed_devices']} | {case['telemetry_mode']} "
            f"| {case['n']} | {case['p95_ms']} |"
        )
    lines.extend(
        [
            "",
            "Repetição nesta máquina, só modo fresh, amostra curta. "
            "Ela não substitui a evidência registrada (n=25, três modos):",
            "",
            "| devices | modo | n | p95 ms |",
            "| --- | --- | --- | --- |",
        ]
    )
    for case in report["poll_off"]["this_run"]["cases"]:
        lines.append(
            f"| {case['agent_managed_devices']} | {case['telemetry_mode']} "
            f"| {case['n']} | {case['p95_ms']} |"
        )
    lines.extend(
        [
            "",
            "## Com poll",
            "",
            report["poll_on"]["note"],
            "",
            "| devices | n | p50 ms | p95 ms | p99 ms | sockets |",
            "| --- | --- | --- | --- | --- | --- |",
        ]
    )
    for case in report["poll_on"]["cases"]:
        latency = case["latency"]
        lines.append(
            f"| {case['agent_managed_devices']} | {latency['n']} "
            f"| {latency['p50_ms']} | {latency['p95_ms']} | {latency['p99_ms']} "
            f"| {case['connector_calls']} |"
        )
    suite = report.get("suite")
    lines.extend(["", "## Suíte", "", str(suite) if suite else "ainda não registrada", ""])
    return "\n".join(lines)


def _fixture_report() -> dict:
    blank = {
        "agent_managed_devices": 100,
        "telemetry_mode": "fresh",
        "n": 1,
        "p50_ms": 1.0,
        "p95_ms": 1.0,
        "p99_ms": 1.0,
        "percentile_method": "nearest-rank",
    }
    poll_on = {
        "agent_managed_devices": 100,
        "connector_calls": 0,
        "latency": {"n": 1, "p50_ms": 1.0, "p95_ms": 1.0, "p99_ms": 1.0},
    }
    return build_report(
        {"path": POLL_OFF_EVIDENCE, "cases": [blank]},
        {"cases": [blank]},
        [poll_on],
        suite=None,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--samples", type=int, default=5)
    parser.add_argument("--warmups", type=int, default=1)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--suite-note", default=None)
    parser.add_argument("--check-contract", action="store_true")
    parser.add_argument("--worker", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--devices", type=int, default=100)
    args = parser.parse_args(argv)
    if args.check_contract:
        source = (ROOT / POLL_OFF_SCRIPT).read_text(encoding="utf-8")
        if "No app.py/bootstrap workers" not in source:
            raise RuntimeError("poll-off script no longer states its limit")
        _reject_ceiling_language(_fixture_report())
        return 0
    if not 1 <= args.samples <= 25 or not 0 <= args.warmups <= 5:
        raise RuntimeError("samples must be 1..25 and warmups 0..5")
    if args.worker:
        if args.devices not in (100, 500):
            raise RuntimeError("worker devices must be 100 or 500")
        report = _run_poll_on(args.devices, args.samples, args.warmups)
        sys.stdout.write(json.dumps(report) + "\n")
        return 0
    if args.output and args.output.exists():
        raise RuntimeError("output already exists")
    poll_on_cases = []
    for count in (100, 500):
        safe_env = {
            key: os.environ[key]
            for key in ("PATH", "LANG", "LC_ALL", "TMPDIR", "SYSTEMROOT")
            if key in os.environ
        }
        safe_env["PYTHON_DOTENV_DISABLED"] = "1"
        worker = subprocess.run(
            [
                sys.executable,
                str(Path(__file__).resolve()),
                "--worker",
                "--devices",
                str(count),
                "--samples",
                str(args.samples),
                "--warmups",
                str(args.warmups),
            ],
            cwd=ROOT,
            env=safe_env,
            capture_output=True,
            text=True,
            timeout=300,
            check=False,
        )
        if worker.returncode != 0:
            detail = (worker.stdout or worker.stderr)[-800:]
            raise RuntimeError(f"poll-on worker {count} failed: {detail}")
        poll_on_cases.append(json.loads(worker.stdout))
    report = build_report(
        _recorded_poll_off(),
        _this_run_poll_off(args.samples, args.warmups),
        poll_on_cases,
        suite=args.suite_note,
    )
    encoded = json.dumps(report, indent=2) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(encoded, encoding="utf-8")
        args.output.with_suffix(".md").write_text(
            render_markdown(report), encoding="utf-8"
        )
    sys.stdout.write(encoded)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        sys.stderr.write(f"{exc}\n")
        raise SystemExit(1) from exc
