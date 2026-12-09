"""CYPHER65 // /v3 React SPA host.

Serves the Vite build from ``web/dist`` (override with
``app.config["V3_DIST_DIR"]``). Deep links fall back to ``index.html``.
The strict v3 CSP is set by a blueprint ``after_request`` hook, so it also
covers error responses (asset 404s raised by ``send_from_directory``). Blueprint
hooks run before the global one, which only uses ``setdefault`` and so never
overrides it.
"""

import os

from flask import Blueprint, Response, abort, current_app, send_from_directory

from services.security_headers import build_v3_csp

v3_bp = Blueprint("v3", __name__, url_prefix="/v3")

_DEFAULT_DIST = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "dist"
)
_NOT_BUILT = "v3 não compilado. Rode: npm --prefix web ci && npm --prefix web run build"


def _dist_dir() -> str:
    return current_app.config.get("V3_DIST_DIR") or _DEFAULT_DIST


@v3_bp.after_request
def _with_csp(response):
    response.headers["Content-Security-Policy"] = build_v3_csp(
        current_app.config.get("V3_SENTRY_DSN")
    )
    response.headers["X-Frame-Options"] = "DENY"
    return response


def _serve_index():
    dist = _dist_dir()
    if not os.path.isfile(os.path.join(dist, "index.html")):
        resp = Response(_NOT_BUILT, status=503, mimetype="text/plain")
        resp.headers["Cache-Control"] = "no-store"
        return resp
    resp = send_from_directory(dist, "index.html")
    resp.headers["Cache-Control"] = "no-store"
    return resp


@v3_bp.route("", strict_slashes=False)
@v3_bp.route("/<path:subpath>")
def v3_index(subpath=""):
    if subpath.startswith("assets/"):
        abort(404)
    return _serve_index()


@v3_bp.route("/assets/<path:filename>")
def v3_asset(filename):
    resp = send_from_directory(os.path.join(_dist_dir(), "assets"), filename)
    resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return resp
