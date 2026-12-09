"""No GET /api/* route hands operator-private snapshot data to a caller
without login (security finding, cycle 1).

Seeds the poll snapshot with marker strings in the operator's wallet,
worker, account and lightning fields, then calls every GET /api/* rule as a
remote anonymous caller (direct and reverse-proxied) with auth enforced and
asserts no marker appears in any response body.
"""

import re

import pytest

import app as app_module

app = app_module.app

MARK = "LEAKMARK7f3a"
SEED = {
    "btc_address": f"bc1q{MARK}addr",
    "address": f"bc1q{MARK}addr",
    "worker": {"name": f"{MARK}-worker", "hashrate": 1.0e12},
    "worker_name": f"{MARK}-worker",
    "account": {"user": f"{MARK}-account"},
    "lightning": {"address": f"{MARK}@ln.test"},
}
CALLERS = {
    "remote": ({"REMOTE_ADDR": "203.0.113.5"}, {}),
    "proxied": ({"REMOTE_ADDR": "127.0.0.1"}, {"X-Forwarded-For": "198.51.100.7"}),
}
# Long-lived / streaming endpoints are not request-response.
SKIP = re.compile(r"(stream|events/live|sse)")


def _get_rules():
    out = []
    for rule in app.url_map.iter_rules():
        if not rule.rule.startswith("/api/") or "GET" not in rule.methods:
            continue
        if SKIP.search(rule.rule):
            continue
        path = rule.rule
        for arg in rule.arguments:
            path = re.sub(rf"<(?:[^:<>]+:)?{arg}>", "1" if "id" in arg else "x", path)
        out.append(path)
    return sorted(set(out))


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("API_KEY", "test-only-not-a-real-key")
    app.config["TESTING"] = True
    for key, value in SEED.items():
        monkeypatch.setitem(app_module.latest_snapshot, key, value)
    return app.test_client()


@pytest.mark.parametrize("caller", sorted(CALLERS))
def test_no_get_api_route_leaks_operator_data_to_anonymous(client, caller):
    environ, headers = CALLERS[caller]
    leaks = []
    for path in _get_rules():
        try:
            resp = client.get(path, environ_overrides=environ, headers=headers)
        except Exception as exc:  # a crash with dummy args is not a leak
            assert MARK not in str(exc), f"{path}: {exc}"
            continue
        body = resp.get_data(as_text=True)
        if MARK in body:
            leaks.append(f"{resp.status_code} {path}")
    assert not leaks, leaks
