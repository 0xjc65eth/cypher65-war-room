"""Security: the /v3 SPA is read-only — it never reaches a command endpoint.

Scans every non-test source file under ``web/src`` and fails if it:

* references an ``/api/...`` path that ``services.mutation_auth`` classifies as
  a dangerous mutation (device commands, power plugs, wallet, purchases…) —
  tied to that canonical list, so new command routes are covered for free;
* references device-control / command / confirmation / automation paths;
* issues any HTTP method other than GET, or calls ``fetch``/XHR/WebSocket
  outside ``web/src/api/client.ts`` (whose ``apiGet`` hard-codes GET).

Adding a write path to v3 must be a deliberate, security-reviewed change to
this test, never a silent drift.
"""
import pathlib
import re

import pytest

from services.mutation_auth import is_dangerous_mutation

pytestmark = pytest.mark.usefixtures("no_market_network")

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB_SRC = ROOT / "web" / "src"
CLIENT = WEB_SRC / "api" / "client.ts"

_TEST_FILE = re.compile(r"\.(test|spec)\.[tj]sx?$")
_API_LITERAL = re.compile(r"""['"`](/api/[^'"`\s]*)""")
_TEMPLATE_EXPR = re.compile(r"\$\{[^}]*\}")

FORBIDDEN_PATH = re.compile(
    r"^/api/("
    r"devices/[^/]+/(command|commands|test)"  # routes/device_control.py
    r"|axe-fleet/devices/[^/]+/(restart|identify|pause|resume|config|refresh)"
    r"|axe-fleet/(power-plugs|miners|scan|test-devices|devices/restore)"
    r"|alerts/acknowledge|automation|auto-pilot"
    r"|upgrade|connect-wallet|set-address|settings|rentals|agent"
    r")"
    r"|confirm"
)
FORBIDDEN_METHOD = re.compile(r"""method\s*:\s*['"`](?!GET['"`])""", re.IGNORECASE)
RAW_NETWORK = re.compile(r"\b(fetch\s*\(|XMLHttpRequest|WebSocket\s*\(|EventSource\s*\(|sendBeacon)")


def _sources():
    files = [
        p for p in WEB_SRC.rglob("*")
        if p.suffix in (".ts", ".tsx", ".js", ".jsx") and not _TEST_FILE.search(p.name)
    ]
    assert files, "web/src not found or empty — guard would be vacuous"
    return files


def _api_paths(text: str):
    for raw in _API_LITERAL.findall(text):
        path = _TEMPLATE_EXPR.sub("x", raw).split("?", 1)[0]
        yield path


def test_guard_sees_the_known_read_endpoints():
    found = {p for f in _sources() for p in _api_paths(f.read_text())}
    assert "/api/snapshot" in found  # proves the scanner actually extracts paths


@pytest.mark.parametrize("path", [
    "/api/devices/x/command",
    "/api/axe-fleet/devices/x/restart",
    "/api/axe-fleet/power-plugs/x/off",
    "/api/alerts/acknowledge",
])
def test_guard_would_catch_command_paths(path):
    assert FORBIDDEN_PATH.search(path) or is_dangerous_mutation(path, "POST")


def test_no_command_or_mutation_endpoints_in_web_src():
    offenders = []
    for f in _sources():
        for path in _api_paths(f.read_text()):
            if is_dangerous_mutation(path, "POST") or FORBIDDEN_PATH.search(path):
                offenders.append(f"{f.relative_to(ROOT)}: {path}")
    assert not offenders, offenders


# The one sanctioned non-GET call: renewing the login session. It swaps a
# refresh token for an access token and touches no tenant data or device.
SESSION = ROOT / "web" / "src" / "api" / "session.ts"
SESSION_ONLY_PATHS = {"/api/auth/refresh"}


def _session_is_refresh_only(text: str) -> bool:
    return set(_api_paths(text)) == SESSION_ONLY_PATHS and len(RAW_NETWORK.findall(text)) == 1


def test_session_module_only_renews_the_login():
    # Guards the exception below: session.ts may make exactly one raw call,
    # and only to the refresh endpoint.
    assert _session_is_refresh_only(SESSION.read_text())


def test_no_non_get_methods_in_web_src():
    offenders = [
        str(f.relative_to(ROOT))
        for f in _sources()
        if FORBIDDEN_METHOD.search(f.read_text())
        and not (f == SESSION and _session_is_refresh_only(f.read_text()))
    ]
    assert not offenders, offenders


def test_network_calls_only_through_api_client():
    offenders = [
        str(f.relative_to(ROOT))
        for f in _sources()
        if f not in (CLIENT, SESSION) and RAW_NETWORK.search(f.read_text())
    ]
    assert not offenders, offenders


INLINE_STYLE_OR_HTML = re.compile(
    r"dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML|setAttribute\(\s*['\"`]style"
    r"|createElement\(\s*['\"`]style|<style[\s>]|\.cssText\s*="
)


# The one sanctioned raw-HTML use: the Anatomy figure, an SVG generated at
# build time (web/scripts/build-figures.mjs) with no user data in it.
FIGURE = ROOT / "web" / "src" / "figures" / "EnlaceFigure.tsx"
FIGURE_SVG = ROOT / "web" / "src" / "figures" / "enlace.svg.ts"
_FIGURE_ONLY_HTML = re.compile(r"dangerouslySetInnerHTML=\{\{\s*__html:\s*ENLACE_SVG\s*\}\}")
_SVG_UNSAFE = re.compile(r"<script|<style|style=|\son[a-z]+=|javascript:|<foreignObject", re.IGNORECASE)


def _figure_is_static_svg_only(text: str) -> bool:
    rest = _FIGURE_ONLY_HTML.sub("", text, count=1)
    return (
        len(_FIGURE_ONLY_HTML.findall(text)) == 1
        and "from './enlace.svg'" in text
        and not INLINE_STYLE_OR_HTML.search(rest)
    )


def test_figure_svg_is_generated_static_and_style_free():
    # Guards the exception below: the injected SVG is a generated constant
    # with no script, handlers or inline style (style-src can drop
    # 'unsafe-inline' later without breaking it).
    svg = FIGURE_SVG.read_text()
    assert svg.startswith("// GERADO por scripts/build-figures.mjs")
    assert not _SVG_UNSAFE.search(svg), _SVG_UNSAFE.search(svg)
    assert _figure_is_static_svg_only(FIGURE.read_text())


def test_no_inline_style_or_html_injection_in_web_src():
    """Keeps the door open to dropping style-src 'unsafe-inline' from the v3
    CSP: React ``style={...}`` props go through CSSOM and are fine; injected
    <style> elements, style attributes and raw HTML are not."""
    offenders = [
        str(f.relative_to(ROOT))
        for f in _sources()
        if INLINE_STYLE_OR_HTML.search(f.read_text())
        and not (f == FIGURE and _figure_is_static_svg_only(f.read_text()))
    ]
    assert not offenders, offenders


def test_api_client_is_get_only():
    text = CLIENT.read_text()
    assert "method: 'GET'" in text
    assert not re.search(r"export\s+(async\s+)?function\s+api(Post|Put|Patch|Delete)", text)
