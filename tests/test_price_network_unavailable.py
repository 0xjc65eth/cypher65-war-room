"""A failed price or network source must read as unavailable, never as 'not set'."""

import services.snapshot_assembly as sa
from tests.test_snapshot_assembly import ADDRESS, _patch_fetchers


def test_session_snapshot_marks_failed_sources_unavailable(monkeypatch):
    _patch_fetchers(monkeypatch, sa, height=857200, usd=61234)
    monkeypatch.setattr(sa, "_fetch_global_network", lambda: (None, None, None))
    monkeypatch.setattr(sa, "_fetch_global_btc_price", lambda: {})
    snap = sa._build_snapshot(ADDRESS, "miner")
    assert snap["network"]["height"] is None
    assert snap["network"]["unavailable"] is True
    assert snap["btc_price"]["usd"] is None
    assert snap["btc_price"]["unavailable"] is True
    assert snap["btc_price"]["stale"] is False


def test_session_snapshot_healthy_sources_are_available(monkeypatch):
    _patch_fetchers(monkeypatch, sa, height=857200, usd=61234)
    snap = sa._build_snapshot(ADDRESS, "miner")
    assert snap["network"]["unavailable"] is False
    assert snap["btc_price"]["unavailable"] is False
    assert snap["btc_price"]["stale"] is False


def test_btc_fetch_fallback_is_flagged_stale(monkeypatch):
    monkeypatch.setattr(sa, "btc_price_cache", {"data": {"bitcoin": {"usd": 50000}}, "ts": 1})
    monkeypatch.setattr(sa, "_fetch_json", lambda *a, **k: None)
    quote = sa._fetch_global_btc_price()
    assert quote["bitcoin"]["usd"] == 50000
    assert quote["_stale"] is True


def test_session_snapshot_shows_cached_price_as_stale(monkeypatch):
    _patch_fetchers(monkeypatch, sa, height=857200, usd=61234)
    monkeypatch.setattr(
        sa, "_fetch_global_btc_price", lambda: {"bitcoin": {"usd": 50000}, "_stale": True}
    )
    snap = sa._build_snapshot(ADDRESS, "miner")
    assert snap["btc_price"]["usd"] == 50000
    assert snap["btc_price"]["stale"] is True
    assert snap["btc_price"]["unavailable"] is False


def test_legacy_console_labels_distinguish_failure_from_waiting():
    from pathlib import Path

    src = (Path(__file__).resolve().parents[1] / "static/src/39b-dashboard.js").read_text()
    assert "fonte BTC indisponível · sem cache" in src
    assert "fonte de rede indisponível · sem cache" in src
    assert "preço não informado" not in src
    built = (Path(__file__).resolve().parents[1] / "static/app.js").read_text()
    assert "fonte BTC indisponível · sem cache" in built


def test_rental_history_exists_after_boot():
    import app as app_module

    conn = app_module.get_db()
    try:
        row = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='rental_history'"
        ).fetchone()
    finally:
        conn.close()
    assert row is not None


def test_global_poll_skips_address_endpoints_without_an_address(monkeypatch):
    import app as app_module

    seen = []

    def _fake_json(url, timeout=10):
        seen.append(url)
        raise RuntimeError("offline")

    import services.state as state

    # monkeypatch restores these objects even though _do_poll reassigns them.
    monkeypatch.setattr(app_module, "latest_snapshot", app_module.latest_snapshot)
    monkeypatch.setattr(state, "latest_snapshot", state.latest_snapshot)
    monkeypatch.setattr(app_module, "BTC_ADDRESS", "")
    monkeypatch.setattr(app_module, "fetch_json", _fake_json)
    monkeypatch.setattr(app_module, "fetch_text", lambda url, timeout=8: None)
    try:
        app_module._do_poll()
    except Exception:
        pass
    assert seen, "poll should still fetch global endpoints"
    assert not any("/user/" in u or "/account/" in u or "address=" in u for u in seen)
