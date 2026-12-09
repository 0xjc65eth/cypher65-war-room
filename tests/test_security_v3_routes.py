"""Security: /v3 SPA host — CSP strength, traversal, cache headers.

Complements tests/test_v3_routes.py. Every /v3 response (including 404s
and the 503 not-built page) must carry the strict v3 policy, never the
legacy one with ``script-src 'unsafe-inline'``.
"""
import pytest

from app import app
from services.security_headers import V3_BASE_CSP, build_v3_csp

pytestmark = pytest.mark.usefixtures("no_market_network")

SENTINEL = b"TOP-SECRET-SENTINEL"


@pytest.fixture
def client(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text('<div id="root"></div>')
    (dist / "assets" / "app.js").write_text("console.log(1)")
    (dist / "secret-in-dist.txt").write_text(SENTINEL.decode())
    (tmp_path / "secret.txt").write_text(SENTINEL.decode())
    old = app.config.get("V3_DIST_DIR")
    app.config["V3_DIST_DIR"] = str(dist)
    app.config["TESTING"] = True
    yield app.test_client()
    app.config["V3_DIST_DIR"] = old


def _directives(csp: str) -> dict:
    out = {}
    for part in csp.split(";"):
        tokens = part.split()
        if tokens:
            out[tokens[0]] = tokens[1:]
    return out


# ── CSP strength ─────────────────────────────────────────────────────────


def test_v3_csp_core_directives():
    d = _directives(V3_BASE_CSP)
    assert d["default-src"] == ["'self'"]
    assert d["script-src"] == ["'self'"]
    assert d["object-src"] == ["'none'"]
    assert d["base-uri"] == ["'self'"]
    assert d["form-action"] == ["'self'"]
    assert d["connect-src"] == ["'self'"]
    assert d["frame-ancestors"] == ["'none'"]


def test_v3_csp_has_no_eval_wasm_blob_or_wildcards():
    for value in ("'unsafe-eval'", "'wasm-unsafe-eval'", "blob:", "*", "http:", "https:"):
        for name, tokens in _directives(V3_BASE_CSP).items():
            assert value not in tokens, f"{value} in {name}"


def test_v3_csp_only_relaxation_is_style_unsafe_inline():
    relaxed = [
        name for name, tokens in _directives(V3_BASE_CSP).items()
        if "'unsafe-inline'" in tokens or "'unsafe-hashes'" in tokens
    ]
    assert relaxed == ["style-src"]


def test_v3_csp_dsn_never_adds_eval_or_inline_script():
    csp = build_v3_csp("https://abc@o1.ingest.sentry.io/123")
    script = _directives(csp)["script-src"]
    assert "'unsafe-inline'" not in script and "'unsafe-eval'" not in script
    assert _directives(csp)["frame-ancestors"] == ["'none'"]


@pytest.mark.parametrize("path", [
    "/v3", "/v3/", "/v3/painel/console", "/v3/assets/app.js",
    "/v3/assets/nao-existe.js", "/v3/assets/../../secret.txt",
])
def test_every_v3_response_has_strict_csp(client, path):
    r = client.get(path)
    assert r.headers["Content-Security-Policy"] == build_v3_csp(None), (path, r.status_code)


def test_v3_not_built_503_has_strict_csp(tmp_path):
    old = app.config.get("V3_DIST_DIR")
    app.config["V3_DIST_DIR"] = str(tmp_path / "missing")
    try:
        r = app.test_client().get("/v3")
    finally:
        app.config["V3_DIST_DIR"] = old
    assert r.status_code == 503
    assert r.headers["Content-Security-Policy"] == build_v3_csp(None)


def test_v3_hardening_headers_present(client):
    r = client.get("/v3")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert r.headers["Referrer-Policy"] == "no-referrer"
    assert "camera=()" in r.headers["Permissions-Policy"]


# ── path traversal ───────────────────────────────────────────────────────


@pytest.mark.parametrize("p", [
    "/v3/assets/../secret-in-dist.txt",
    "/v3/assets/..%2fsecret-in-dist.txt",
    "/v3/assets/%2e%2e/secret-in-dist.txt",
    "/v3/assets/%2e%2e%2f%2e%2e%2fsecret.txt",
    "/v3/assets/..%5c..%5csecret.txt",
    "/v3/assets/....//....//secret.txt",
    "/v3/assets//etc/passwd",
    "/v3/assets/%2fetc%2fpasswd",
    "/v3/assets/app.js%00.txt",
])
def test_v3_asset_traversal_never_leaks(client, p):
    r = client.get(p)
    assert r.status_code in (400, 404), (p, r.status_code)
    assert SENTINEL not in r.data
    assert b"root:" not in r.data


def test_v3_assets_prefix_on_catch_all_is_404(client):
    # The catch-all must not serve index.html for assets/* (would mask 404s).
    assert client.get("/v3/assets/").status_code == 404


# ── cache headers ────────────────────────────────────────────────────────


def test_index_and_deep_links_are_no_store(client):
    for p in ("/v3", "/v3/painel/console"):
        assert "no-store" in client.get(p).headers["Cache-Control"]


def test_missing_asset_404_is_not_cached_immutable(client):
    r = client.get("/v3/assets/nao-existe.js")
    assert r.status_code == 404
    assert "immutable" not in r.headers.get("Cache-Control", "")


def test_api_used_by_v3_is_no_store(client):
    r = client.get("/api/alerts?limit=1")
    assert "no-store" in r.headers["Cache-Control"]
