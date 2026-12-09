"""The real app must serve the Thermal Timeline it links to (sidebar + v3 nav)."""


def test_app_registers_thermal_timeline_routes():
    from app import app

    rules = {rule.rule for rule in app.url_map.iter_rules()}
    assert "/thermal-timeline" in rules
    assert "/api/thermal-timeline" in rules
    assert "/api/thermal-timeline/devices" in rules


def test_thermal_timeline_page_and_api_respond(monkeypatch):
    monkeypatch.delenv("API_KEY", raising=False)
    monkeypatch.delenv("TENANT_API_KEYS", raising=False)
    from app import app

    client = app.test_client()
    assert client.get("/thermal-timeline").status_code == 200
    # self-host open mode: the default tenant's picker answers with JSON
    resp = client.get("/api/thermal-timeline/devices")
    assert resp.status_code == 200
    assert isinstance(resp.get_json().get("devices"), list)
