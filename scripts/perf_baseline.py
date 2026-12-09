"""
CYPHER65 // In-process performance baseline (reproducible, no network)
======================================================================
Measures, with the Flask test client (no server, no background pollers, no
external API calls):

  * p50 / p95 latency of the hot dashboard routes over N calls
  * raw and gzip byte size of the shipped frontend payload

Honest telemetry: every number is measured on the machine that runs this
script; nothing is estimated. Compare runs only on the same machine.

Usage:
    SECRET_KEY=test-secret-0123456789 python scripts/perf_baseline.py [--n 200] [--json]
"""
import argparse
import gzip
import json
import os
import statistics
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

ROUTES = ["/", "/api/healthz", "/api/v1/status"]
ASSETS = ["static/app.js", "static/style.css"]


def _pct(values, p):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(len(ordered) * p))]


def measure_routes(client, n):
    out = {}
    for route in ROUTES:
        client.get(route)  # warm-up (template compile, lazy imports)
        lat = []
        status = None
        size = 0
        for _ in range(n):
            t0 = time.perf_counter()
            resp = client.get(route)
            lat.append((time.perf_counter() - t0) * 1000.0)
            status = resp.status_code
            size = len(resp.get_data())
        out[route] = {
            "status": status,
            "p50_ms": round(statistics.median(lat), 3),
            "p95_ms": round(_pct(lat, 0.95), 3),
            "bytes": size,
        }
    return out


def measure_assets():
    out = {}
    for rel in ASSETS:
        path = os.path.join(ROOT, rel)
        if not os.path.exists(path):
            out[rel] = None
            continue
        raw = open(path, "rb").read()
        out[rel] = {"bytes": len(raw), "gzip_bytes": len(gzip.compress(raw, 6))}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    os.environ.setdefault("SECRET_KEY", "test-secret-0123456789")
    # Never touch the operator's data/war_room.sqlite: config.DB_PATH is read
    # from the environment at import time, so point it at a throwaway file.
    os.environ["DB_PATH"] = os.path.join(tempfile.mkdtemp(prefix="c65-perf-"), "war_room.sqlite")
    import app as app_module  # noqa: E402

    app_module.app.config["TESTING"] = True
    with app_module.app.test_client() as client:
        result = {"n": args.n, "routes": measure_routes(client, args.n), "assets": measure_assets()}

    if args.json:
        print(json.dumps(result, indent=2))
        return
    print(f"routes (n={args.n}, in-process test client)")
    for route, r in result["routes"].items():
        print(f"  {route:<22} {r['status']}  p50={r['p50_ms']:>8.3f}ms  p95={r['p95_ms']:>8.3f}ms  {r['bytes']} B")
    print("assets")
    for rel, a in result["assets"].items():
        if a:
            print(f"  {rel:<22} {a['bytes']} B raw  {a['gzip_bytes']} B gzip")


if __name__ == "__main__":
    main()
