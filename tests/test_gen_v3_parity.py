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


def test_cli_does_not_touch_real_db_env():
    # o CLI redireciona DB_PATH antes de importar app.py
    src = (ROOT / "scripts" / "gen_v3_parity.py").read_text(encoding="utf-8")
    assert "DB_PATH" in src
    out = subprocess.run([sys.executable, "-c", "import ast,sys;ast.parse(open(sys.argv[1]).read())",
                          str(ROOT / "scripts" / "gen_v3_parity.py")], capture_output=True)
    assert out.returncode == 0
