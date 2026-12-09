"""Poller-free Flask server for the v3 Playwright suite (playwright.v3.config.js).

Imports ``app`` without running its ``__main__`` block, so no poll pool,
watchdog or external fetch thread is started: the suite only ever talks to
this local process, and every ``/api/*`` call is intercepted in the browser.

Environment is forced to test values before ``app`` is imported:
- ``DB_PATH`` / ``CYPHER65_DATA_DIR`` point at a fresh temp dir (removed on exit);
- ``SECRET_KEY`` is the fixed E2E test key (never a real one);
- ``RATE_LIMIT_PER_MINUTE`` is raised so the suite never hits the limiter.

Usage: python scripts/e2e_v3_server.py <port>
"""
import os
import shutil
import signal
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E2E_SECRET_KEY = "e2e-test-secret-key-0123456789abcdef"


def main() -> int:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8777
    if not os.path.isfile(os.path.join(ROOT, "web", "dist", "index.html")):
        print("web/dist/index.html ausente. Rode: npm --prefix web run build", file=sys.stderr)
        return 2

    data_dir = tempfile.mkdtemp(prefix="cypher65-v3-e2e.")
    os.environ["CYPHER65_DATA_DIR"] = data_dir
    os.environ["DB_PATH"] = os.path.join(data_dir, "war_room.sqlite")
    os.environ["SECRET_KEY"] = E2E_SECRET_KEY
    os.environ["RATE_LIMIT_PER_MINUTE"] = "10000"

    def _stop(signum, frame):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    os.chdir(ROOT)
    sys.path.insert(0, ROOT)
    try:
        from app import app  # noqa: E402 - env must be set before import

        app.run(host="127.0.0.1", port=port, debug=False, use_reloader=False, threaded=True)
    finally:
        shutil.rmtree(data_dir, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
