"""Fleet devices (agent or server polled) must raise model-aware alerts."""

import sqlite3

from core.alerts.fleet_alerts import (
    FleetAlertEvaluator,
    fleet_family,
    resolve_cleared_fleet_alerts,
)


def _dev(**kw):
    base = {
        "id": "d1",
        "name": "bitaxe-01",
        "tenant_id": "t1",
        "model": "Gamma 601",
        "type": "bitaxe",
        "status": "ONLINE",
        "telemetry": {
            "hashrate_hs": 1_150_000_000_000,
            "expected_hashrate": 1_200_000_000_000,
            "temperature": 58.0,
            "temp_vreg": 64.0,
            "shares_accepted": 1000,
            "shares_rejected": 2,
            "ts": 1_000,
        },
    }
    tel = kw.pop("telemetry", None)
    base.update(kw)
    if tel is not None:
        base["telemetry"] = {**base["telemetry"], **tel}
    return base


def _cats(alerts):
    return sorted((a.category, a.severity) for a in alerts)


def test_family_by_model_and_type():
    assert fleet_family({"model": "Gamma 601", "type": "bitaxe"}) == "bitaxe"
    assert fleet_family({"model": "NerdQAxe+", "type": ""}) == "bitaxe"
    assert fleet_family({"model": "Antminer S19j Pro", "type": "cgminer"}) == "asic"
    assert fleet_family({"model": "Whatsminer M50", "type": ""}) == "asic"
    assert fleet_family({"model": "", "type": ""}) == "unknown"


def test_healthy_bitaxe_raises_nothing():
    alerts, _ = FleetAlertEvaluator().evaluate([_dev()], now=2_000)
    assert alerts == []


def test_hot_bitaxe_asic_and_vr_are_critical_and_tenant_scoped():
    alerts, _ = FleetAlertEvaluator().evaluate(
        [_dev(telemetry={"temperature": 90.0, "temp_vreg": 101.0})], now=2_000
    )
    assert _cats(alerts) == [("temperature", "CRIT"), ("vr_temperature", "CRIT")]
    assert {a.tenant_id for a in alerts} == {"t1"}
    assert {a.device_id for a in alerts} == {"d1"}
    assert all(a.alert_type == "fleet" for a in alerts)


def test_warm_bitaxe_is_a_warning():
    alerts, _ = FleetAlertEvaluator().evaluate(
        [_dev(telemetry={"temperature": 72.0})], now=2_000
    )
    assert _cats(alerts) == [("temperature", "WARN")]


def test_antminer_normal_chip_temp_does_not_alert_but_95_does():
    ev = FleetAlertEvaluator()
    s19 = dict(model="Antminer S19j Pro", type="cgminer", id="s1", name="s19")
    ok, _ = ev.evaluate([_dev(telemetry={"temperature": 72.0}, **s19)], now=2_000)
    assert ok == []
    hot, _ = ev.evaluate([_dev(telemetry={"temperature": 96.0}, **s19)], now=2_000)
    assert _cats(hot) == [("temperature", "CRIT")]


def test_offline_and_stale_and_zero_and_low_hashrate():
    ev = FleetAlertEvaluator()
    assert _cats(ev.evaluate([_dev(status="OFFLINE")], now=2_000)[0]) == [
        ("device_offline", "CRIT")
    ]
    assert _cats(ev.evaluate([_dev(id="d2", status="STALE")], now=2_000)[0]) == [
        ("telemetry_stale", "WARN")
    ]
    assert _cats(
        ev.evaluate([_dev(id="d3", telemetry={"hashrate_hs": 0})], now=2_000)[0]
    ) == [("hashrate_drop", "CRIT")]
    assert _cats(
        ev.evaluate(
            [_dev(id="d4", telemetry={"hashrate_hs": 900_000_000_000})], now=2_000
        )[0]
    ) == [("hashrate_drop", "WARN")]


def test_paused_device_with_zero_hashrate_is_not_an_alert():
    alerts, _ = FleetAlertEvaluator().evaluate(
        [_dev(status="PAUSED", telemetry={"hashrate_hs": 0})], now=2_000
    )
    assert alerts == []


def test_reject_rate_needs_enough_shares():
    ev = FleetAlertEvaluator()
    few, _ = ev.evaluate(
        [_dev(telemetry={"shares_accepted": 10, "shares_rejected": 3})], now=2_000
    )
    assert few == []
    many, _ = ev.evaluate(
        [_dev(id="d9", telemetry={"shares_accepted": 900, "shares_rejected": 60})],
        now=2_000,
    )
    assert _cats(many) == [("reject_rate", "WARN")]


def test_cooldown_prevents_repeats_and_clear_is_reported():
    ev = FleetAlertEvaluator()
    hot = _dev(telemetry={"temperature": 90.0, "temp_vreg": 60.0})
    first, _ = ev.evaluate([hot], now=2_000)
    again, _ = ev.evaluate([hot], now=2_100)
    assert len(first) == 1 and again == []
    later, _ = ev.evaluate([hot], now=2_000 + 301)
    assert len(later) == 1
    _, cleared = ev.evaluate([_dev()], now=2_400)
    assert ("t1", "d1", "temperature") in cleared


def test_resolve_cleared_marks_only_matching_fleet_alerts(tmp_path):
    db = tmp_path / "a.sqlite"
    conn = sqlite3.connect(db)
    conn.execute(
        "CREATE TABLE alerts (id INTEGER PRIMARY KEY, ts INT, severity TEXT, category TEXT,"
        " message TEXT, device_id TEXT, alert_type TEXT, is_acknowledged INT, active INT,"
        " meta TEXT, tenant_id TEXT)"
    )
    rows = [
        ("t1", "d1", "temperature", "fleet"),
        ("t1", "d1", "temperature", "threshold"),
        ("t2", "d1", "temperature", "fleet"),
        ("t1", "d1", "reject_rate", "fleet"),
    ]
    for tid, did, cat, typ in rows:
        conn.execute(
            "INSERT INTO alerts (ts, severity, category, message, device_id, alert_type,"
            " is_acknowledged, active, meta, tenant_id) VALUES (1,'CRIT',?,'',?,?,0,1,'{}',?)",
            (cat, did, typ, tid),
        )
    conn.commit()
    conn.close()
    resolve_cleared_fleet_alerts(str(db), [("t1", "d1", "temperature")])
    conn = sqlite3.connect(db)
    active = conn.execute(
        "SELECT tenant_id, category, alert_type FROM alerts WHERE active=1 ORDER BY id"
    ).fetchall()
    conn.close()
    assert active == [
        ("t1", "temperature", "threshold"),
        ("t2", "temperature", "fleet"),
        ("t1", "reject_rate", "fleet"),
    ]


def test_app_fleet_alerts_persist_per_tenant_and_only_notify_operator(monkeypatch):
    import app as app_module
    from core.alerts.fleet_alerts import FleetAlertEvaluator

    class FakeRegistry:
        def list_devices(self, with_telemetry=False):
            assert with_telemetry is True
            return [
                _dev(id="own", tenant_id="default", telemetry={"temperature": 90.0, "temp_vreg": 60.0}),
                _dev(id="other", tenant_id="t2", telemetry={"temperature": 90.0, "temp_vreg": 60.0}),
            ]

    calls = {"persist": [], "push": [], "webhook": []}

    class FakeEngine:
        def persist(self, alerts):
            calls["persist"].extend(alerts)

        def dispatch_push(self, alerts):
            calls["push"].extend(alerts)

        def dispatch_webhook(self, alerts):
            calls["webhook"].extend(alerts)

    monkeypatch.setattr(app_module, "_axe_registry", FakeRegistry())
    monkeypatch.setattr(app_module, "_alert_engine", FakeEngine())
    monkeypatch.setattr(app_module, "_fleet_alert_evaluator", FleetAlertEvaluator())
    out = app_module._evaluate_fleet_alerts()
    assert {(a.tenant_id, a.device_id) for a in out} == {("default", "own"), ("t2", "other")}
    assert len(calls["persist"]) == 2
    assert [a.device_id for a in calls["push"]] == ["own"]
    assert [a.device_id for a in calls["webhook"]] == ["own"]


def test_named_tenant_snapshot_gets_only_its_own_alerts(monkeypatch):
    import app as app_module
    import routes.dashboard_routes as dr

    conn = app_module.get_db()
    conn.execute("DELETE FROM alerts WHERE alert_type='fleet_test'")
    for tid, msg in (("tenant-x", "x hot"), ("tenant-y", "y hot"), ("default", "op hot")):
        conn.execute(
            "INSERT INTO alerts (ts, severity, category, message, device_id, alert_type,"
            " is_acknowledged, active, meta, tenant_id) VALUES (?,?,?,?,?,?,0,1,'{}',?)",
            (2_000_000_000, "CRIT", "temperature", msg, "d", "fleet_test", tid),
        )
    conn.commit()
    conn.close()
    try:
        msgs = [a["message"] for a in dr._tenant_active_alerts("tenant-x")]
        assert "x hot" in msgs
        assert "y hot" not in msgs and "op hot" not in msgs
    finally:
        conn = app_module.get_db()
        conn.execute("DELETE FROM alerts WHERE alert_type='fleet_test'")
        conn.commit()
        conn.close()


def test_registered_but_never_seen_machine_is_not_an_outage():
    fresh = {"id": "n1", "name": "new", "tenant_id": "t1", "model": "Gamma 601",
             "type": "bitaxe", "status": "OFFLINE", "telemetry": None, "last_seen": 0}
    alerts, _ = FleetAlertEvaluator().evaluate([fresh], now=2_000)
    assert alerts == []
    registered_only = dict(fresh, last_seen=1_500)
    assert FleetAlertEvaluator().evaluate([registered_only], now=2_000)[0] == []
    seen_before = dict(fresh, last_seen=1_500, telemetry={"hashrate_hs": 1, "ts": 1_400})
    alerts, _ = FleetAlertEvaluator().evaluate([seen_before], now=2_000)
    assert [(a.category, a.severity) for a in alerts] == [("device_offline", "CRIT")]
