"""Testes do gerador da lista de paridade do War Room v3 (scripts/gen_v3_parity.py).

Sem rede, sem dispositivos reais e sem importar app.py: o mapa de rotas usa um
app Flask mínimo.
"""
import importlib.util
import re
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

HEADER = "| Módulo | Tipo | Função | Origem | Rotas de API | Spec legado | Seção v3 | Status v3 |"
DASHBOARD = ROOT / "templates" / "dashboard.html"
REGISTRY = ROOT / "web" / "src" / "nav" / "registry.ts"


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


def test_render_markdown_table_and_status(monkeypatch):
    # Fixture usa ids reais (hero-worker): isola do V3_STATUS de produção.
    monkeypatch.setattr(gen, "V3_STATUS", {})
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
    row = {ln.split(" | ")[3]: ln for ln in md.splitlines() if "dashboard.html#" in ln}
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


# ── I-2: modais, elementos-âncora e seções de docs ancoradas ──────────────

MIXED_HTML = """<body>
<section class="panel" id="admin-panel" data-module="admin">
  <h2 class="panel__eyebrow">ADMIN</h2>
  <div class="panel__subtitle">AUDIT</div>
  <div class="admin-audit" id="admin-audit" hidden>
    <select id="admin-audit-tenant"></select>
    <span data-src="/api/admin/audit"></span>
  </div>
  <div id="not-anchored">x</div>
</section>
<div id="ap-arm-modal" class="modal-overlay">
  <div class="modal"><div class="modal__header">
    <span class="modal__title">ARMAR AUTO-PILOT</span>
    <button data-close="ap-arm-modal">x</button>
  </div>
  <div class="modal__body"><input id="ap-arm-type"><a href="/api/autopilot/arm">a</a></div></div>
</div>
<div class="modal-overlay"><div class="modal__title">SEM ID</div></div>
<section class="section" id="section-docs" data-module="docs">
  <section class="doc-section" id="docs-overview"><h2 class="doc-section__title">1 · Overview</h2></section>
  <section class="doc-section" id="docs-support"><h2 class="doc-section__title">11 · Support</h2></section>
</section>
</body>"""

ANCHORS = {"admin-panel", "admin-audit", "docs-support"}


def _mixed():
    return {p["id"]: p for p in gen.extract_panels(MIXED_HTML, anchors=ANCHORS)}


def test_extract_panels_emits_modal_overlays_with_id_as_modal_rows():
    by_id = _mixed()
    modal = by_id["ap-arm-modal"]
    assert modal["kind"] == "modal"
    assert modal["eyebrow"] == "ARMAR AUTO-PILOT"
    assert modal["modules"] == []
    assert modal["apis"] == ["/api/autopilot/arm"]
    # modal sem id não tem âncora: não vira linha
    assert all(p["eyebrow"] != "SEM ID" for p in by_id.values())


def test_extract_panels_emits_anchored_non_section_elements():
    by_id = _mixed()
    el = by_id["admin-audit"]
    assert el["kind"] == "elemento"
    assert el["modules"] == ["admin"]  # herdado da seção que o contém
    assert el["apis"] == ["/api/admin/audit"]
    assert "not-anchored" not in by_id
    assert by_id["admin-panel"]["kind"] == "painel"


def test_extract_panels_emits_anchored_doc_sections_only():
    by_id = _mixed()
    assert by_id["docs-support"]["kind"] == "documentação"
    assert by_id["docs-support"]["eyebrow"] == "11 · Support"
    assert "docs-overview" not in by_id
    assert by_id["section-docs"]["kind"] == "painel"


def test_extract_panels_document_order_and_default_has_no_extra_rows():
    ids = [p["id"] for p in gen.extract_panels(MIXED_HTML, anchors=ANCHORS)]
    assert ids == ["admin-panel", "admin-audit", "ap-arm-modal", "section-docs", "docs-support"]
    # sem âncoras: modais com id continuam gerando linha; elemento e docs-support não
    plain = [p["id"] for p in gen.extract_panels(MIXED_HTML)]
    assert plain == ["admin-panel", "ap-arm-modal", "section-docs"]


def test_modal_rows_get_js_routes_and_spec_links_by_id():
    panels = gen.extract_panels(MIXED_HTML, anchors=ANCHORS)
    js = "(function () {\n  function arm() {\n    document.getElementById('ap-arm-modal').classList.add('open');\n" \
         "    return authFetch('/api/autopilot/state');\n  }\n})();\n"
    unassigned = gen.attach_js_routes(panels, {"a.js": js})
    by_id = {p["id"]: p for p in panels}
    assert by_id["ap-arm-modal"]["apis"] == ["/api/autopilot/arm", "/api/autopilot/state"]
    assert unassigned == []
    specs = [{"file": "arm.spec.js", "title": "t", "mentions": ["ap-arm-modal"], "routes": [], "modules": []}]
    md = gen.render_markdown(panels, [], specs, [])
    row = next(ln for ln in md.splitlines() if "`dashboard.html#ap-arm-modal`" in ln)
    assert "| modal |" in row and "arm.spec.js" in row


REGISTRY_SNIPPET = """
export const MODULES: Module[] = [
  {
    id: 'painel',
    label: 'Painel',
    group: 'operacao',
    sections: [
      s('console', 'Console da operação', 'operation-console'),
      s('cotacoes', 'Cotações', 'operation-console'),
    ],
  },
  {
    id: 'hash-market',
    label: 'Hash Market',
    group: 'analise',
    sections: [s('mercado', 'Mercado SHA-256', 'market-panel'), s('matriz', 'Matriz (P(≥1))', 'decision-matrix-panel')],
  },
  { id: 'equipamentos', label: 'Equipamentos', group: 'operacao', sections: [s('energy', 'Energy', '/energy-advisor')] },
];
"""


def test_parse_registry_sections():
    regs = gen.parse_registry(REGISTRY_SNIPPET)
    assert regs == [
        {"module": "painel", "section": "console", "label": "Console da operação", "anchor": "operation-console"},
        {"module": "painel", "section": "cotacoes", "label": "Cotações", "anchor": "operation-console"},
        {"module": "hash-market", "section": "mercado", "label": "Mercado SHA-256", "anchor": "market-panel"},
        {"module": "hash-market", "section": "matriz", "label": "Matriz (P(≥1))", "anchor": "decision-matrix-panel"},
        {"module": "equipamentos", "section": "energy", "label": "Energy", "anchor": "/energy-advisor"},
    ]
    assert gen.registry_dom_anchors(regs) == {"operation-console", "market-panel", "decision-matrix-panel"}


def test_render_tipo_and_v3_crosswalk_columns(monkeypatch):
    # Fixture usa ids reais (docs-support): isola do V3_STATUS de produção.
    monkeypatch.setattr(gen, "V3_STATUS", {})
    panels = gen.extract_panels(MIXED_HTML, anchors=ANCHORS)
    regs = [
        {"module": "administracao", "section": "administracao", "label": "Administração", "anchor": "admin-panel"},
        {"module": "administracao", "section": "auditoria", "label": "Auditoria", "anchor": "admin-audit"},
        {"module": "suporte", "section": "suporte", "label": "Suporte", "anchor": "docs-support"},
        {"module": "equipamentos", "section": "energy-advisor", "label": "Energy", "anchor": "/energy-advisor"},
    ]
    pages = [{"file": "energy_advisor.html", "route": "/energy-advisor", "title": "Energy Advisor", "apis": []}]
    md = gen.render_markdown(panels, pages, [], [], registry=regs)
    assert HEADER in md
    rows = {ln.split(" | ")[3]: ln for ln in md.splitlines() if ln.endswith("| falta |")}
    assert "| elemento |" in rows["`dashboard.html#admin-audit`"]
    assert "`administracao/auditoria`" in rows["`dashboard.html#admin-audit`"]
    assert "| documentação |" in rows["`dashboard.html#docs-support`"]
    assert "`suporte/suporte`" in rows["`dashboard.html#docs-support`"]
    assert "| painel |" in rows["`dashboard.html#admin-panel`"]
    assert "| página |" in rows["`energy_advisor.html`"]
    assert "`equipamentos/energy-advisor`" in rows["`energy_advisor.html`"]
    # modal sem seção v3: célula vazia honesta
    assert rows["`dashboard.html#ap-arm-modal`"].endswith("| — | falta |")


def test_render_summary_counts_by_kind():
    panels = gen.extract_panels(MIXED_HTML, anchors=ANCHORS)
    md = gen.render_markdown(panels, [], [], [], docs_excluded=1)
    assert "- Linhas do `dashboard.html`: 5 (painel 2, modal 1, elemento 1, documentação 1; " \
           "excluídas 1 seções de documentação)" in md


# ── Contra o dashboard e o registry reais (fecha o desvio de âncoras) ─────

def _real_registry():
    text = REGISTRY.read_text(encoding="utf-8")
    regs = gen.parse_registry(text)
    # guarda contra teste vazio: toda chamada s('...') do registry foi lida
    assert len(regs) == len(re.findall(r"\bs\(\s*'", text)) > 40
    return regs


def _real_rows():
    regs = _real_registry()
    html = DASHBOARD.read_text(encoding="utf-8")
    panels = gen.extract_panels(html, anchors=gen.registry_dom_anchors(regs))
    return regs, panels, gen.render_markdown(panels, [], [], [], registry=regs)


def test_every_registry_dom_anchor_has_a_parity_row():
    regs, panels, md = _real_rows()
    anchors = gen.registry_dom_anchors(regs)
    assert {"admin-audit", "docs-support"} <= anchors
    ids = {p["id"] for p in panels}
    missing = sorted(a for a in anchors if a not in ids or f"`dashboard.html#{a}`" not in md)
    assert missing == []


def test_every_registry_page_anchor_is_a_listed_page():
    routes = {route for _f, route in gen.PAGES}
    page_anchors = {r["anchor"] for r in _real_registry() if r["anchor"].startswith("/")}
    assert page_anchors and page_anchors <= routes


def test_every_modal_overlay_with_id_in_dashboard_has_a_modal_row():
    html = DASHBOARD.read_text(encoding="utf-8")
    tags = re.findall(r"<div\b[^>]*>", html)
    expected = sorted(re.search(r'\bid="([^"]+)"', t).group(1) for t in tags
                      if re.search(r'class="[^"]*\bmodal-overlay\b', t) and re.search(r'\bid="', t))
    assert len(expected) == 13
    assert {"ap-arm-modal", "ap-auto-modal", "wallet-modal", "upgrade-modal", "braiins-buy-modal"} <= set(expected)
    _regs, panels, _md = _real_rows()
    modals = sorted(p["id"] for p in panels if p["kind"] == "modal")
    assert modals == expected


def test_v3_status_overrides_only_listed_rows():
    """Status v3 sai de V3_STATUS (id da linha -> feito/testado); o resto segue falta."""
    assert set(gen.V3_STATUS.values()) <= {"feito", "testado"}
    panels = _panels()
    target = next(p for p in panels if p["id"])
    original = dict(gen.V3_STATUS)
    try:
        gen.V3_STATUS.clear()
        gen.V3_STATUS[target["id"]] = "feito"
        md = gen.render_markdown(panels, [], [], [])
    finally:
        gen.V3_STATUS.clear()
        gen.V3_STATUS.update(original)
    rows = [ln for ln in md.splitlines() if ln.startswith("| ") and f"dashboard.html#{target['id']}`" in ln]
    assert len(rows) == 1 and rows[0].endswith("| feito |")
    others = [ln for ln in md.splitlines() if ln.startswith("| ") and ln.endswith(" |") and "dashboard.html" in ln
              and f"dashboard.html#{target['id']}`" not in ln]
    assert others and all(ln.endswith("| falta |") for ln in others)


def test_operation_console_stays_falta_until_fleet_view_is_migrated():
    # Fase 2, fatia 1 migrou só a visão pela pool; telemetria local, histórico,
    # filtro e avisos seguem no legado: "feito" seria exagero.
    assert "operation-console" not in gen.V3_STATUS
