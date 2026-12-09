"""/v3 SPA host: serving, SPA fallback, traversal safety, strict CSP."""
import pytest

from app import app
from services.security_headers import build_csp


@pytest.fixture
def client(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text('<div id="root"></div>')
    (dist / "assets" / "app.js").write_text("console.log(1)")
    (tmp_path / "secret.txt").write_text("TOP-SECRET-SENTINEL")
    old = app.config.get("V3_DIST_DIR")
    app.config["V3_DIST_DIR"] = str(dist)
    app.config["TESTING"] = True
    yield app.test_client()
    app.config["V3_DIST_DIR"] = old


@pytest.fixture
def client_no_dist(tmp_path):
    old = app.config.get("V3_DIST_DIR")
    app.config["V3_DIST_DIR"] = str(tmp_path / "missing")
    app.config["TESTING"] = True
    yield app.test_client()
    app.config["V3_DIST_DIR"] = old


def test_v3_index_served(client):
    r = client.get("/v3")
    assert r.status_code == 200 and b'id="root"' in r.data
    assert "no-store" in r.headers["Cache-Control"]


def test_v3_deep_link_falls_back_to_index(client):
    assert b'id="root"' in client.get("/v3/equipamentos/frota").data


def test_v3_asset_served(client):
    r = client.get("/v3/assets/app.js")
    assert r.status_code == 200
    assert "immutable" in r.headers["Cache-Control"]


def test_v3_missing_asset_is_404(client):
    assert client.get("/v3/assets/nao-existe.js").status_code == 404


@pytest.mark.parametrize("p", [
    "/v3/assets/../../secret.txt",
    "/v3/assets/..%2f..%2fsecret.txt",
    "/v3/assets/..%2f..%2f..%2fsecret.txt",
])
def test_v3_traversal_is_404(client, p):
    r = client.get(p)
    assert r.status_code == 404
    assert b"TOP-SECRET-SENTINEL" not in r.data


@pytest.mark.parametrize("p", ["/v3/..%2fsecret.txt", "/v3/..%2f..%2fsecret.txt"])
def test_v3_catch_all_traversal_never_reads_filesystem(client, p):
    # The SPA catch-all never maps subpath to a file: it serves index.html
    # (deep-link fallback by design), never the sentinel outside dist.
    r = client.get(p)
    assert b"TOP-SECRET-SENTINEL" not in r.data
    assert b'id="root"' in r.data


def test_v3_asset_304_keeps_immutable_cache_control(client):
    first = client.get("/v3/assets/app.js")
    etag = first.headers["ETag"]
    r = client.get("/v3/assets/app.js", headers={"If-None-Match": etag})
    assert r.status_code == 304
    cc = r.headers["Cache-Control"]
    assert "immutable" in cc and "max-age=31536000" in cc and "no-store" not in cc


def test_v3_missing_build_is_503(client_no_dist):
    r = client_no_dist.get("/v3")
    assert r.status_code == 503 and b"npm --prefix web run build" in r.data


def test_legacy_index_untouched_without_dist(client_no_dist):
    assert client_no_dist.get("/").status_code == 200


def test_v3_csp_has_no_unsafe_inline_script(client):
    csp = client.get("/v3").headers["Content-Security-Policy"]
    script = [d for d in csp.split(";") if d.strip().startswith("script-src")][0]
    assert "'unsafe-inline'" not in script and "'self'" in script


def test_legacy_csp_unchanged(client):
    assert client.get("/").headers["Content-Security-Policy"] == build_csp(None)
