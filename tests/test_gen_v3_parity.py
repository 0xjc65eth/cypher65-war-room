"""Testes do gerador da lista de paridade do War Room v3 (scripts/gen_v3_parity.py).

Sem rede, sem dispositivos reais e sem importar app.py: o mapa de rotas usa um
app Flask mínimo.
"""
import importlib.util
import subprocess
import sys
from pathlib import Path

from flask import Flask

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "tests" / "fixtures" / "v3_parity" / "mini_dashboard.html"

_spec = importlib.util.spec_from_file_location("gen_v3_parity", ROOT / "scripts" / "gen_v3_parity.py")
gen = importlib.util.module_from_spec(_spec)
sys.modules["gen_v3_parity"] = gen
_spec.loader.exec_module(gen)

HEADER = "| Módulo | Função | Origem | Rotas de API | Spec legado | Status v3 |"


def _panels():
    return gen.extract_panels(FIXTURE.read_text(encoding="utf-8"))


def test_extract_panels_ids_in_order_and_docs_excluded():
    ids = [p["id"] for p in _panels()]
    assert ids == ["hero-worker", "account-panel", "account-inner", "events-panel"]
    assert "docs-overview" not in ids


def test_extract_panels_eyebrow_and_modules():
    by_id = {p["id"]: p for p in _panels()}
    assert by_id["hero-worker"]["eyebrow"] == "TELEMETRIA DO WORKER"
    assert by_id["hero-worker"]["modules"] == ["analysis", "fleet"]
    # texto do badge aninhado não entra no eyebrow
    assert by_id["account-panel"]["eyebrow"] == "CONTA"
    # seção aninhada: eyebrow próprio e módulo herdado do pai
    assert by_id["account-inner"]["eyebrow"] == "DETALHE"
    assert by_id["account-inner"]["modules"] == ["wallet"]


def test_extract_panels_api_literals_sorted_unique():
    by_id = {p["id"]: p for p in _panels()}
    assert by_id["hero-worker"]["apis"] == ["/api/worker"]
    assert by_id["account-panel"]["apis"] == ["/api/account/detail"]
    assert by_id["events-panel"]["apis"] == []


def test_extract_specs(tmp_path):
    (tmp_path / "b.spec.js").write_text("test.describe('Segundo bloco', () => { '#hero-worker' });")
    (tmp_path / "a.spec.js").write_text("test('primeiro teste', async () => {});")
    (tmp_path / "ignorado.txt").write_text("x")
    (tmp_path / "support").mkdir()
    specs = gen.extract_specs(tmp_path)
    assert [s["file"] for s in specs] == ["a.spec.js", "b.spec.js"]
    assert specs[0]["title"] == "primeiro teste"
    assert specs[1]["title"] == "Segundo bloco"


def test_list_api_routes_sorted_unique_api_only():
    app = Flask(__name__)
    app.add_url_rule("/api/zeta", "zeta", lambda: "")
    app.add_url_rule("/api/alfa", "alfa_get", lambda: "", methods=["GET"])
    app.add_url_rule("/api/alfa", "alfa_post", lambda: "", methods=["POST"])
    app.add_url_rule("/api/item/<int:i>", "item", lambda i: "")
    app.add_url_rule("/health", "health", lambda: "")
    app.add_url_rule("/apix-not", "apix", lambda: "")
    routes = gen.list_api_routes(app)
    assert routes == sorted(set(routes))
    assert "/api/alfa" in routes and routes.count("/api/alfa") == 1
    assert "/api/zeta" in routes and "/api/item/<int:i>" in routes
    assert "/health" not in routes
    assert all(r.startswith("/api") for r in routes)


def _render():
    pages = [{"file": "energy_advisor.html", "title": "Energy Advisor", "apis": ["/api/energy-advisor/devices"]}]
    specs = [
        {"file": "energy-advisor.spec.js", "title": "Energy", "mentions": []},
        {"file": "hero.spec.js", "title": "Hero", "mentions": ["hero-worker"]},
    ]
    return gen.render_markdown(_panels(), pages, specs, ["/api/alfa", "/api/zeta"])


def test_render_markdown_table_and_status():
    md = _render()
    assert HEADER in md
    rows = [ln for ln in md.splitlines() if ln.startswith("| ") and ln.endswith("| falta |")]
    # 4 painéis + 1 página separada
    assert len(rows) == 5
    # toda linha da tabela de paridade (após o cabeçalho) termina em falta
    start = md.splitlines().index(HEADER)
    for ln in md.splitlines()[start + 2:]:
        if not ln.startswith("|"):
            break
        assert ln.endswith("| falta |")
    assert "hero.spec.js" in md and "energy-advisor.spec.js" in md
    assert "dashboard.html#hero-worker" in md


def test_render_markdown_routes_audit_and_spec_list():
    md = _render()
    assert "| Rota | Timestamp na resposta |" in md
    assert "| `/api/alfa` | a auditar |" in md
    assert "| `/api/zeta` | a auditar |" in md
    assert "gen_v3_parity.py" in md
    assert "| `hero.spec.js` | Hero |" in md


def test_render_is_deterministic_and_timestamp_free():
    assert _render() == _render()


JS_FIXTURE = ROOT / "tests" / "fixtures" / "v3_parity" / "js" / "10-sample.js"


def _attributed():
    panels = _panels()
    unassigned = gen.attach_js_routes(panels, {"10-sample.js": JS_FIXTURE.read_text(encoding="utf-8")})
    return {p["id"]: p for p in panels}, unassigned


def test_attach_js_routes_by_function_block():
    by_id, _ = _attributed()
    # rota no mesmo bloco que a referência a #hero-worker; a do HTML permanece
    assert by_id["hero-worker"]["apis"] == ["/api/worker", "/api/worker/detail", "/api/worker/summary"]
    # referência por id filho (prefixo `account-panel-`) no mesmo bloco
    assert by_id["account-panel"]["apis"] == ["/api/account/detail", "/api/worker/detail", "/api/worker/summary"]
    assert by_id["events-panel"]["apis"] == ["/api/events"]


def test_attach_js_routes_follows_one_call_hop():
    js = (
        "(function () {\n"
        "  function renderHalving(s) {\n    document.getElementById('halving-panel');\n  }\n"
        "  async function loadSnap() {\n    const r = await authFetch('/api/snap');\n    renderHalving(r);\n  }\n"
        "  function unrelated() {\n    return authFetch('/api/other');\n  }\n"
        "})();\n")
    panels = [{"id": "halving-panel", "apis": [], "modules": []}, {"id": "x-panel", "apis": [], "modules": []}]
    unassigned = gen.attach_js_routes(panels, {"a.js": js})
    assert panels[0]["apis"] == ["/api/snap"]
    assert panels[1]["apis"] == []
    assert [u["route"] for u in unassigned] == ["/api/other"]


def test_filename_module_is_only_a_hint_never_a_panel_cell():
    js = "(function () {\n  function poll() {\n    return authFetch('/api/automation/status');\n  }\n})();\n"
    panels = [{"id": "a-panel", "eyebrow": "A", "apis": [], "modules": ["automations"]}]
    unassigned = gen.attach_js_routes(panels, {"41-automations.js": js})
    assert panels[0]["apis"] == []
    assert unassigned == [{"route": "/api/automation/status", "files": ["41-automations.js"],
                           "module_hint": ["automations"]}]
    md = gen.render_markdown(panels, [], [], [], unassigned=unassigned)
    assert "| `/api/automation/status` | `41-automations.js` | automations |" in md


def test_attach_js_routes_reports_unassigned_honestly():
    by_id, unassigned = _attributed()
    routes = [u["route"] for u in unassigned]
    assert routes == ["/api/later", "/api/orphan/thing"]
    assert unassigned[0]["files"] == ["10-sample.js"]
    assert all("/api/orphan/thing" not in p["apis"] for p in by_id.values())


def test_extract_specs_collects_routes_and_modules(tmp_path):
    (tmp_path / "x.spec.js").write_text(
        "test('x', async () => { await page.route('**/api/events*', r => r);"
        " page.locator('[data-module=\"alerts\"]'); page.locator('#hero-worker-extra'); });")
    spec = gen.extract_specs(tmp_path)[0]
    assert "/api/events" in spec["routes"]
    assert "alerts" in spec["modules"]


def test_render_spec_links_by_id_prefix_route_and_module():
    by_id, _ = _attributed()
    specs = [
        {"file": "pfx.spec.js", "title": "t", "mentions": ["hero-worker-extra"], "routes": [], "modules": []},
        {"file": "route.spec.js", "title": "t", "mentions": [], "routes": ["/api/events"], "modules": []},
        {"file": "mod.spec.js", "title": "t", "mentions": [], "routes": [], "modules": ["wallet"]},
    ]
    md = gen.render_markdown(list(by_id.values()), [], specs, [])
    row = {ln.split(" | ")[2]: ln for ln in md.splitlines() if "dashboard.html#" in ln}
    assert "pfx.spec.js" in row["`dashboard.html#hero-worker`"]
    assert "route.spec.js" in row["`dashboard.html#events-panel`"]
    assert "mod.spec.js" in row["`dashboard.html#account-panel`"]
    assert "pfx.spec.js" not in row["`dashboard.html#events-panel`"]


def test_render_lists_unassigned_routes_and_heuristic_note():
    by_id, unassigned = _attributed()
    md = gen.render_markdown(list(by_id.values()), [], [], [], unassigned=unassigned)
    assert "## Rotas não atribuídas" in md
    assert "| `/api/orphan/thing` | `10-sample.js` | — |" in md
    assert "heurísticos" in md


def test_load_app_redirects_db_path(tmp_path, monkeypatch):
    sentinel = tmp_path / "real.sqlite"
    monkeypatch.setenv("DB_PATH", str(sentinel))
    seen = {}

    class FakeApp:
        pass

    def fake_import():
        seen["db"] = gen.os.environ["DB_PATH"]
        return FakeApp()

    monkeypatch.setattr(gen, "_import_app", fake_import)
    app = gen._load_app()
    assert isinstance(app, FakeApp)
    assert seen["db"] != str(sentinel)
    assert Path(seen["db"]).name == "war_room.sqlite"
    assert not sentinel.exists()
