"""chart-data ?limit is clamped to 1..1000; junk never 500s, never LIMIT -1."""

from unittest.mock import MagicMock, patch

import pytest

from app import app

pytestmark = pytest.mark.usefixtures("no_market_network")


@pytest.fixture
def client():
    app.config["TESTING"] = True
    with app.test_client() as flask_client:
        yield flask_client


def _limit_passed(client, query):
    registry = MagicMock()
    registry.get_device.return_value = {"id": "d1", "name": "Bitaxe"}
    registry.get_telemetry_chart_data.return_value = {"ts": []}
    with patch("axe_fleet.routes._registry", registry):
        response = client.get(f"/api/axe-fleet/devices/d1/chart-data{query}")
    assert response.status_code == 200
    return registry.get_telemetry_chart_data.call_args.kwargs["limit"]


@pytest.mark.parametrize(
    "query,expected",
    [
        ("", 120),
        ("?limit=50", 50),
        ("?limit=1000", 1000),
        ("?limit=1001", 1000),
        ("?limit=999999999", 1000),
        ("?limit=0", 1),
        ("?limit=-1", 1),
        ("?limit=-500", 1),
        ("?limit=abc", 120),
        ("?limit=1.5", 120),
        ("?limit=", 120),
    ],
)
def test_limit_is_clamped(client, query, expected):
    assert _limit_passed(client, query) == expected


def test_negative_limit_never_reaches_sqlite_unbounded(client, tmp_path):
    """End to end on a real registry: LIMIT -1 would return every row."""
    import json
    import sqlite3

    from axe_fleet.registry import DeviceRegistry

    db_path = str(tmp_path / "fleet.sqlite")

    def get_db():
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        return conn

    reg = DeviceRegistry(get_db)
    reg.ensure_tables()
    conn = get_db()
    conn.execute(
        "INSERT INTO axe_devices (id, name, ip_address, added_at, updated_at, tenant_id) "
        "VALUES ('d1', 'm', '192.168.1.9', 1, 1, 'default')"
    )
    for i in range(5):
        conn.execute(
            "INSERT INTO axe_telemetry (ts, device_id, payload, tenant_id) VALUES (?, 'd1', ?, 'default')",
            (1_700_000_000 + i, json.dumps({"hashrate_hs": 1})),
        )
    conn.commit()
    conn.close()

    with patch("axe_fleet.routes._registry", reg):
        unbounded = client.get("/api/axe-fleet/devices/d1/chart-data?limit=-1")
        default = client.get("/api/axe-fleet/devices/d1/chart-data")
    assert unbounded.status_code == 200
    assert unbounded.get_json()["count"] == 1
    assert default.get_json()["count"] == 5
