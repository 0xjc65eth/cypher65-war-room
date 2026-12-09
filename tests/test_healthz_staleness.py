"""/healthz states data freshness explicitly (V2 · E1.2).

Contract:
  * always HTTP 200 and ok=True: a provider outage must not make Render's
    health check restart-loop the process;
  * status in {"ok", "stale", "no_data"}; stale threshold = 3 x POLL_INTERVAL;
  * before the first poll, age_s is null (it used to be now - 0, an invented
    ~1.7e9-second age) and status is "no_data";
  * legacy keys (ok, last_poll_ts, now, cloud, persistence, rate_limit_scope)
    stay for existing consumers (scripts/verify_production.py).
"""
import os
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-0123456789-abcdef0123456789")
    import app as app_module

    app_module.app.config["TESTING"] = True
    return app_module


def _get(mod, monkeypatch, snapshot):
    monkeypatch.setattr(mod, "latest_snapshot", snapshot)
    resp = mod.app.test_client().get("/api/healthz")
    assert resp.status_code == 200
    return resp.get_json()


def test_no_data_before_first_poll(mod, monkeypatch):
    body = _get(mod, monkeypatch, {})
    assert body["ok"] is True
    assert body["status"] == "no_data"
    assert body["age_s"] is None
    assert body["stale"] is False
    assert body["last_poll_ts"] is None
    assert body["stale_after_s"] == 3 * mod.POLL_INTERVAL


def test_fresh_snapshot_is_ok(mod, monkeypatch):
    body = _get(mod, monkeypatch, {"ts": int(time.time()) - 1})
    assert body["status"] == "ok"
    assert body["stale"] is False
    assert 0 <= body["age_s"] <= 5


def test_old_snapshot_is_stale_but_still_200(mod, monkeypatch):
    old = int(time.time()) - (3 * mod.POLL_INTERVAL + 30)
    body = _get(mod, monkeypatch, {"ts": old})
    assert body["ok"] is True
    assert body["status"] == "stale"
    assert body["stale"] is True
    assert body["age_s"] >= 3 * mod.POLL_INTERVAL


def test_legacy_keys_preserved(mod, monkeypatch):
    body = _get(mod, monkeypatch, {"ts": int(time.time())})
    for key in ("ok", "last_poll_ts", "now", "age_s", "cloud", "persistence", "rate_limit_scope"):
        assert key in body
    assert body["rate_limit_scope"] == "process"
