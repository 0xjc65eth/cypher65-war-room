"""Prometheus metrics endpoint (V2 · E1.3).

* GET /api/admin/metrics, behind the shared admin gate (localhost without a
  proxy header, or a valid X-API-Key). A proxied request (Render) without the
  key is rejected: that's the classic "localhost gate behind a proxy" hole.
* text/plain; version=0.0.4, stdlib only.
* Unknown values are omitted, never exported as 0 (honest telemetry).
"""
import os
import sys
import time

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from services.metrics_export import CONTENT_TYPE, collect, render  # noqa: E402


def _samples(text):
    return [ln for ln in text.splitlines() if ln and not ln.startswith("#")]


def test_unknown_values_are_omitted_not_zero():
    text = render(collect(now=1000, last_poll_ts=None, stale_after_s=45))
    names = [s.split(" ")[0] for s in _samples(text)]
    assert "cypher65_snapshot_age_seconds" not in names
    assert "cypher65_snapshot_stale" not in names
    assert "cypher65_errors_24h" not in names
    assert "cypher65_snapshot_stale_after_seconds" in names
    # Headers still describe the absent series.
    assert "# TYPE cypher65_snapshot_age_seconds gauge" in text


def test_values_render_in_exposition_format():
    sli = {"window_s": 3600, "breach": {}, "updated_at": 1,
           "completude_rentals": {"value": 0.98, "target": 0.95, "status": "ok", "samples": 3},
           "frescura_market": {"value": None, "target": 0.99, "status": "unknown", "samples": 0}}
    text = render(collect(now=1000, last_poll_ts=900, stale_after_s=45, errors_24h=3,
                          degradations_24h=0, degradations_since_boot=7, sli_summary=sli))
    s = _samples(text)
    assert "cypher65_snapshot_age_seconds 100" in s
    assert "cypher65_snapshot_stale 1" in s
    assert "cypher65_errors_24h 3" in s
    assert "cypher65_degradations_24h 0" in s  # a real, measured zero is kept
    assert "cypher65_degradations_since_boot_total 7" in s
    assert 'cypher65_sli_value{sli="completude_rentals"} 0.98' in s
    assert 'cypher65_sli_target{sli="frescura_market"} 0.99' in s
    assert not any(x.startswith('cypher65_sli_value{sli="frescura_market"}') for x in s)
    assert text.endswith("\n")


def test_nan_and_non_numeric_are_dropped():
    text = render([("x", "gauge", "h", float("nan"), None), ("y", "gauge", "h", "12", None)])
    assert _samples(text) == []


def test_label_values_are_escaped():
    text = render([("x", "gauge", "h", 1, {"k": 'a"b\\c\nd'})])
    assert 'cypher65_x{k="a\\"b\\\\c\\nd"} 1' in text


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-0123456789-abcdef0123456789")
    monkeypatch.setenv("API_KEY", "operator-key-for-tests-0123456789")
    import app as app_module

    app_module.app.config["TESTING"] = True
    monkeypatch.setattr(app_module, "latest_snapshot", {"ts": int(time.time()) - 2})
    return app_module.app.test_client()


def test_endpoint_serves_prometheus_text_on_localhost(client):
    resp = client.get("/api/admin/metrics")
    assert resp.status_code == 200
    assert resp.headers["Content-Type"] == CONTENT_TYPE
    body = resp.get_data(as_text=True)
    assert "cypher65_snapshot_age_seconds" in body
    assert "cypher65_snapshot_stale 0" in body


def test_endpoint_rejects_proxied_request_without_key(client):
    resp = client.get("/api/admin/metrics", headers={"X-Forwarded-For": "203.0.113.9"})
    assert resp.status_code == 403


def test_endpoint_rejects_non_loopback_without_key(client):
    resp = client.get("/api/admin/metrics", environ_base={"REMOTE_ADDR": "203.0.113.9"})
    assert resp.status_code == 403


def test_endpoint_rejects_wrong_key_even_on_localhost(client):
    resp = client.get("/api/admin/metrics", headers={"X-API-Key": "wrong"})
    assert resp.status_code == 403


def test_endpoint_accepts_operator_key_when_proxied(client):
    resp = client.get(
        "/api/admin/metrics",
        headers={"X-Forwarded-For": "203.0.113.9", "X-API-Key": "operator-key-for-tests-0123456789"},
    )
    assert resp.status_code == 200
