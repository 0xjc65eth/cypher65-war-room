"""HSTS + Permissions-Policy (V2 · E2.2).

* Strict-Transport-Security is sent only when the deployment is HTTPS: a cloud
  deploy (Render terminates TLS; the app has no ProxyFix, so request.is_secure
  is False there) or a request that Flask already sees as secure. The plain
  HTTP LAN self-host never receives it (an HSTS pin on a LAN IP would break
  http:// access). No includeSubDomains, no preload: conservative.
* Permissions-Policy denies powerful features the dashboard never uses
  (verified: no getUserMedia/geolocation/PaymentRequest/USB/serial in static/).
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

CLOUD_FLAGS = ("RENDER", "RENDER_SERVICE_ID", "RENDER_INSTANCE_ID", "CLOUD_MODE")


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-0123456789-abcdef0123456789")
    for flag in CLOUD_FLAGS:
        monkeypatch.delenv(flag, raising=False)
    import app as app_module

    app_module.app.config["TESTING"] = True
    return app_module.app.test_client()


def test_no_hsts_on_plain_http_self_host(client):
    resp = client.get("/api/healthz")
    assert "Strict-Transport-Security" not in resp.headers


def test_hsts_on_https_request(client):
    resp = client.get("/api/healthz", base_url="https://localhost")
    hsts = resp.headers.get("Strict-Transport-Security", "")
    assert hsts == "max-age=31536000"
    assert "preload" not in hsts and "includeSubDomains" not in hsts


def test_hsts_on_cloud_deploy(client, monkeypatch):
    monkeypatch.setenv("CLOUD_MODE", "1")
    resp = client.get("/api/healthz")
    assert resp.headers.get("Strict-Transport-Security") == "max-age=31536000"


def test_permissions_policy_denies_unused_features(client):
    pp = client.get("/").headers.get("Permissions-Policy", "")
    for feature in ("camera=()", "microphone=()", "geolocation=()", "payment=()", "usb=()"):
        assert feature in pp
