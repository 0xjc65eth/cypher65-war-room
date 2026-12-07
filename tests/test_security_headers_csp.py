"""CSP builder contract (V2 · E1.1).

Bug fixed: with SENTRY_DSN set, templates/dashboard.html loads the browser SDK
from https://browser.sentry-cdn.com and the SDK posts events to the DSN host,
but the CSP allowed neither origin, so frontend error capture was silently
dead. The CSP must allow exactly those two origins, only when a well-formed
DSN is configured, and stay byte-identical otherwise.
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from services.security_headers import BASE_CSP, SENTRY_SDK_ORIGIN, build_csp, sentry_ingest_origin  # noqa: E402

LEGACY_CSP = (
    "default-src 'self'; "
    "    script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data:; "
    "connect-src 'self' https://cdn.jsdelivr.net; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'self'; "
    "form-action 'self'"
)


def _directive(csp, name):
    for part in csp.split(";"):
        part = part.strip()
        if part.startswith(name + " "):
            return part
    return ""


def test_without_dsn_csp_is_byte_identical_to_legacy():
    assert BASE_CSP == LEGACY_CSP
    assert build_csp("") == LEGACY_CSP
    assert build_csp(None) == LEGACY_CSP


def test_with_dsn_allows_sdk_origin_and_ingest_host():
    csp = build_csp("https://abc123@o42.ingest.sentry.io/4500000")
    script = _directive(csp, "script-src")
    connect = _directive(csp, "connect-src")
    assert SENTRY_SDK_ORIGIN == "https://browser.sentry-cdn.com"
    assert SENTRY_SDK_ORIGIN in script
    assert "https://o42.ingest.sentry.io" in connect
    # The ingest host is never allowed to execute script, and the SDK CDN is
    # never allowed as an exfiltration target.
    assert "ingest.sentry.io" not in script
    assert "browser.sentry-cdn.com" not in connect
    # Everything else is untouched.
    assert "https://cdn.jsdelivr.net" in script and "https://cdn.jsdelivr.net" in connect
    assert "object-src 'none'" in csp and "frame-ancestors 'self'" in csp


def test_self_hosted_sentry_with_port_keeps_port():
    assert sentry_ingest_origin("https://k@sentry.example.org:9000/7") == "https://sentry.example.org:9000"


@pytest.mark.parametrize(
    "dsn",
    [
        "not a url",
        "ftp://k@host.example/1",
        "https://k@/1",
        "https://k@evil.example; script-src *",
        "https://k@ho st.example/1",
        "javascript:alert(1)",
        "https://k@host.example:notaport/1",
    ],
)
def test_malformed_dsn_adds_nothing(dsn):
    assert sentry_ingest_origin(dsn) == ""
    assert build_csp(dsn) == LEGACY_CSP


def test_index_response_carries_sentry_origins_when_dsn_set(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-0123456789-abcdef0123456789")
    import app as app_module

    monkeypatch.setattr(app_module, "_SENTRY_DSN", "https://abc123@o1.ingest.sentry.io/0000000")
    resp = app_module.app.test_client().get("/")
    csp = resp.headers.get("Content-Security-Policy", "")
    assert SENTRY_SDK_ORIGIN in _directive(csp, "script-src")
    assert "https://o1.ingest.sentry.io" in _directive(csp, "connect-src")


def test_index_response_csp_unchanged_without_dsn(monkeypatch):
    monkeypatch.setenv("SECRET_KEY", "test-secret-0123456789-abcdef0123456789")
    import app as app_module

    monkeypatch.setattr(app_module, "_SENTRY_DSN", "")
    resp = app_module.app.test_client().get("/")
    assert resp.headers.get("Content-Security-Policy") == LEGACY_CSP


# ── /v3 strict CSP ──────────────────────────────────────────────────────────
from services.security_headers import build_v3_csp  # noqa: E402


def _directive(csp, name):
    return [d.strip() for d in csp.split(";") if d.strip().startswith(name)][0]


def test_v3_csp_script_src_is_exactly_self():
    csp = build_v3_csp()
    assert _directive(csp, "script-src") == "script-src 'self'"
    assert "jsdelivr" not in csp


def test_v3_csp_with_valid_dsn_adds_sentry_origins():
    csp = build_v3_csp("https://abc@o1.ingest.sentry.io/123")
    assert SENTRY_SDK_ORIGIN in _directive(csp, "script-src")
    assert "https://o1.ingest.sentry.io" in _directive(csp, "connect-src")


def test_v3_csp_with_malformed_dsn_is_identical_to_base():
    assert build_v3_csp("not a dsn; script-src *") == build_v3_csp()
