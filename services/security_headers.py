"""Content-Security-Policy builder (V2 · E1.1).

Pure functions so the policy is unit-testable without a request context.

When the operator configures SENTRY_DSN, ``templates/dashboard.html`` loads the
browser SDK from ``SENTRY_SDK_ORIGIN`` and the SDK posts events to the DSN's
own host. Both origins must be allowed or frontend error capture is silently
blocked by our own CSP. They are added only for a well-formed DSN; anything
else leaves the policy byte-identical to ``BASE_CSP`` (fail-closed: a broken
DSN can never widen the policy or inject directives).
"""

import re
from urllib.parse import urlparse

SENTRY_SDK_ORIGIN = "https://browser.sentry-cdn.com"

# Kept byte-identical to the policy that shipped before V2 (including the
# historical indentation inside the string) so the no-DSN path cannot drift.
BASE_CSP = (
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

_HOST_RE = re.compile(r"^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$")


def sentry_ingest_origin(dsn) -> str:
    """Return ``scheme://host[:port]`` for a well-formed Sentry DSN, else ''."""
    if not dsn or not isinstance(dsn, str):
        return ""
    if any(ch.isspace() for ch in dsn) or ";" in dsn or "," in dsn or "'" in dsn:
        return ""
    try:
        parsed = urlparse(dsn)
        port = parsed.port  # raises ValueError on a non-numeric port
    except ValueError:
        return ""
    if parsed.scheme not in ("https", "http"):
        return ""
    host = (parsed.hostname or "").lower()
    if not host or not _HOST_RE.match(host):
        return ""
    origin = f"{parsed.scheme}://{host}"
    if port:
        origin += f":{port}"
    return origin


def build_csp(sentry_dsn=None) -> str:
    """CSP for every response; widened for Sentry only with a valid DSN."""
    ingest = sentry_ingest_origin(sentry_dsn)
    if not ingest:
        return BASE_CSP
    return BASE_CSP.replace(
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net;",
        f"script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net {SENTRY_SDK_ORIGIN};",
    ).replace(
        "connect-src 'self' https://cdn.jsdelivr.net;",
        f"connect-src 'self' https://cdn.jsdelivr.net {ingest};",
    )


# frame-ancestors 'none': nothing embeds /v3 (no clickjacking surface, not
# even same-origin). style-src 'unsafe-inline' is the only relaxation; React
# style props go through CSSOM and do not need it, so it can be dropped once a
# real-browser check of the 3D view confirms no <style>/style="" injection.
# Never add 'unsafe-eval', 'wasm-unsafe-eval' or blob: here — the 3D view must
# ship plain bundled geometry, not WASM/worker decoders.
V3_BASE_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'; "
    "form-action 'self'"
)


def build_v3_csp(sentry_dsn=None) -> str:
    """Strict CSP for the /v3 React SPA: no inline scripts, no CDN origins.

    Sentry origins are added only for a well-formed DSN (same fail-closed
    rule as ``build_csp``).
    """
    ingest = sentry_ingest_origin(sentry_dsn)
    if not ingest:
        return V3_BASE_CSP
    return V3_BASE_CSP.replace(
        "script-src 'self';", f"script-src 'self' {SENTRY_SDK_ORIGIN};"
    ).replace("connect-src 'self';", f"connect-src 'self' {ingest};")
