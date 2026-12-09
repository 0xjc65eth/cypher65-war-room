"""No raw (|safe) Jinja output inside inline <script> blocks (V2 · E2.1).

A `{{ x|safe }}` inside <script> bypasses autoescaping in a JS context: any
future caller passing user-influenced data would get stored XSS, and the CSP
still allows inline script. The dashboard's old `settings_json|safe` sink was
never fed (always rendered `{}`), so it is replaced by the literal.
"""
import os
import re

TEMPLATES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "templates")
_SCRIPT_RE = re.compile(r"<script\b[^>]*>(.*?)</script>", re.S | re.I)


def _inline_scripts(html):
    return _SCRIPT_RE.findall(html)


def test_no_safe_filter_inside_inline_scripts():
    offenders = []
    for name in sorted(os.listdir(TEMPLATES)):
        if not name.endswith(".html"):
            continue
        html = open(os.path.join(TEMPLATES, name), encoding="utf-8").read()
        for body in _inline_scripts(html):
            if re.search(r"\|\s*safe\b", body):
                offenders.append(name)
    assert offenders == [], f"|safe inside inline <script> in: {offenders}"


def test_settings_cache_boot_global_is_literal_empty_object():
    html = open(os.path.join(TEMPLATES, "dashboard.html"), encoding="utf-8").read()
    assert "window.SETTINGS_CACHE = {};" in html
    assert "settings_json" not in html
