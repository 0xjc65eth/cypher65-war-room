"""The poll-on report stays separate from the poll-off diagnostic."""

import subprocess
import sys


def test_poll_on_report_declares_no_ceiling():
    completed = subprocess.run(
        [sys.executable, "scripts/measure_fleet_poll_on.py", "--check-contract"],
        check=False,
        capture_output=True,
        text=True,
    )
    assert completed.returncode == 0, completed.stderr
