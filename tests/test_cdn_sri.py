"""Subresource Integrity on the pinned Chart.js CDN script (V2 · E2.3).

Provenance of the hash (2026-12-07): sha384 of package/dist/chart.umd.js from
the npm tarball chart.js-4.4.1.tgz, byte-identical to
https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js (both hashed
independently). The old URL (chart.umd.min.js) does not exist in the npm
package: jsDelivr generates it on the fly and its header says "Do NOT use SRI
with dynamically generated files", so the template now loads the published
file. The Sentry browser bundle has no independent second source (it is not
in the @sentry/browser npm tarball), so it gets no integrity pin yet.
"""
import os
import re

DASHBOARD = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "templates", "dashboard.html")
CHART_SRC = "https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js"
CHART_SRI = "sha384-dug+JxfBvklEQdJ4AYuBBAIScUz0bVN73xpy273gcAwHjb3qI0fXmuYNaNfdyYJG"


def _chart_tag():
    html = open(DASHBOARD, encoding="utf-8").read()
    tags = re.findall(r"<script[^>]*chart\.js@[^>]*>", html)
    assert len(tags) == 1, tags
    return tags[0]


def test_chart_loads_published_file_not_cdn_generated_min():
    tag = _chart_tag()
    assert f'src="{CHART_SRC}"' in tag
    assert "chart.umd.min.js" not in tag


def test_chart_has_integrity_and_crossorigin():
    tag = _chart_tag()
    assert f'integrity="{CHART_SRI}"' in tag
    # Cross-origin SRI requires CORS mode, otherwise the browser blocks it.
    assert 'crossorigin="anonymous"' in tag
    assert " defer" in tag
