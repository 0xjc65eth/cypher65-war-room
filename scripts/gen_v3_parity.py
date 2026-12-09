#!/usr/bin/env python3
"""Gera docs/V3_PARITY.md: lista de paridade legado -> War Room v3 (spec §10).

Uso:
    python scripts/gen_v3_parity.py > docs/V3_PARITY.md

Somente stdlib. A saída é determinística (sem timestamps, ordem estável).
Importar app.py só acontece no CLI, com DB_PATH apontando para um diretório
temporário (o import roda init_db()); os pollers só iniciam sob __main__.
"""
from __future__ import annotations

import atexit
import os
import re
import shutil
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "templates"
SPEC_DIR = ROOT / "tests" / "e2e"
STATIC_DIR = ROOT / "static"
JS_SRC_DIR = STATIC_DIR / "src"
REGISTRY_TS = ROOT / "web" / "src" / "nav" / "registry.ts"

# (arquivo em templates/, rota pública no legado)
PAGES = (
    ("energy_advisor.html", "/energy-advisor"),
    ("thermal_timeline.html", "/thermal-timeline"),
    ("mini_war_room.html", "/mini-war-room"),
)

DOCS_RULE = (
    "`<section>` com a classe `doc-section` (as 13 subseções `docs-*` dentro de "
    "`#section-docs`) é documentação e não gera linha, exceto quando é `legacyAnchor` "
    "de uma seção v3 em `web/src/nav/registry.ts` (tipo `documentação`); `#section-docs` "
    "em si (módulo `docs`) gera uma linha. Toda outra `<section>` do `dashboard.html`, "
    "inclusive as aninhadas e as sem `id`, gera uma linha (tipo `painel`)."
)

ROWS_RULE = (
    "Além das `<section>`: todo elemento `.modal-overlay` com `id` gera uma linha do tipo "
    "`modal` (Auto-Pilot, pagamentos, carteira, login etc. — spec §9: cada operação real "
    "precisa de linha e E2E próprio), e todo outro elemento que seja `legacyAnchor` de uma "
    "seção v3 gera uma linha do tipo `elemento`. Módulo de modal/elemento = o `data-module` "
    "do próprio elemento ou o herdado da linha que o contém; `—` quando não há."
)

KIND_ORDER = ("painel", "modal", "elemento", "documentação")

# Status v3 por linha (spec §10): id da linha -> "feito" | "testado". Toda linha
# ausente daqui é "falta". Mantido no gerador (e não à mão no .md) para que
# regenerar a lista não apague o progresso.
# - operation-console segue "falta": a fase 2, fatia 1 migrou só a visão pela
#   pool (/v3/painel/console, tests/e2e-v3/painel.spec.js); telemetria local,
#   histórico por equipamento, filtro e avisos continuam só no legado.
V3_STATUS: dict[str, str] = {
    # Paridade de leitura completa, com teste unitário e E2E. Seções que só
    # migraram parte (console sem telemetria local; alertas sem reconhecer)
    # ficam fora até a paridade toda.
    "operational-overview": "testado",
    # Lote 1 (Análise, Modelos, Hash Market, Equipamentos): paridade de LEITURA
    # com teste unitário e E2E. Ações (comprar/alugar, cadastrar, reiniciar,
    # token de agente, configurar custo) seguem como link para o painel atual.
    "hero-worker": "testado",
    "command-center-panel": "testado",
    "pool-overview": "testado",
    "network-panel": "testado",
    "halving-panel": "testado",
    "fees-panel": "testado",
    "profit-panel": "testado",
    "gauge-panel": "testado",
    "milestones-panel": "testado",
    "leaderboard-panel": "testado",
    "block-hunt-panel": "testado",
    "proximity-panel": "testado",
    "chart-cumulative-p-panel": "testado",
    "chart-share-dist-panel": "testado",
    "session-evidence-panel": "testado",
    "solo-stats-panel": "testado",
    "market-panel": "testado",
    "decision-matrix-panel": "testado",
    "section-fleet": "testado",
    "raio-x": "testado",
    "remote-panel": "testado",
    "hr-compare-panel": "testado",
    "axe-fleet-panel": "testado",
    # Referência: conteúdo estático. Doações/endereços e voto de feedback
    # seguem no painel atual (support-panel fica falta).
    "section-docs": "testado",
    "learning-panel": "testado",
    "docs-support": "testado",
    # Lote 2 (Eventos, Alertas › eventos, Carteira, Administração): leitura.
    # ai-operator-panel fica falta: o núcleo é o chat da IA (POST), no painel atual.
    "live-mining-panel": "testado",
    "chart-hashrate-panel": "testado",
    "chart-pool-panel": "testado",
    "chart-bestdiff-panel": "testado",
    "timeline-panel": "testado",
    "terminal-events-panel": "testado",
    "events-panel": "testado",
    "account-panel": "testado",
    "admin-panel": "testado",
    "admin-analytics": "testado",
    "admin-audit": "testado",
}

_VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
_API_RE = re.compile(r"/api/[A-Za-z0-9_\-./]*[A-Za-z0-9_\-]")


def _find_apis(text: str) -> list[str]:
    return sorted(set(_API_RE.findall(text)))


def _norm(text: str) -> str:
    return " ".join(text.split())


class _PanelParser(HTMLParser):
    """Coleta cada <section> (aninhadas inclusive), cada `.modal-overlay[id]` e cada
    elemento cujo id está em `anchors`, em ordem de abertura."""

    def __init__(self, html: str, anchors=frozenset()):
        super().__init__(convert_charrefs=True)
        self.html = html
        self.anchors = frozenset(anchors)
        self._line_starts = [0]
        for m in re.finditer("\n", html):
            self._line_starts.append(m.end())
        self.sections: list[dict] = []
        self._stack: list[tuple[str, int | None]] = []
        self._capture: dict | None = None

    def _offset(self) -> int:
        line, col = self.getpos()
        return self._line_starts[line - 1] + col

    def _current_section(self) -> int | None:
        for _tag, idx in reversed(self._stack):
            if idx is not None:
                return idx
        return None

    def handle_starttag(self, tag, attrs):
        if tag in _VOID:
            return
        a = {k: (v or "") for k, v in attrs}
        classes = a.get("class", "").split()
        sec_idx = None
        el_id = a.get("id", "")
        if tag == "section":
            kind = "painel"
        elif el_id and "modal-overlay" in classes:
            kind = "modal"
        elif el_id and el_id in self.anchors:
            kind = "elemento"
        else:
            kind = None
        if kind is not None:
            parent = self._current_section()
            own = a.get("data-module", "").split()
            inherited = self.sections[parent]["modules"] if parent is not None else []
            self.sections.append({
                "id": el_id,
                "kind": kind,
                "eyebrow": "",
                "label": _norm(a.get("aria-label", "")),
                "modules": own or list(inherited),
                "docs": kind == "painel" and "doc-section" in classes,
                "cls": classes[0] if classes else "",
                "start": self._offset(),
                "end": None,
                "has_header": False,
            })
            sec_idx = len(self.sections) - 1
        self._stack.append((tag, sec_idx))
        cur = self._current_section()
        if cur is not None and self._capture is None:
            sec = self.sections[cur]
            # Título próprio de modal / seção de docs: só no tipo correspondente,
            # para não mudar o rótulo de nenhuma <section> de painel.
            title_cls = ("modal__title" in classes and sec["kind"] == "modal") or (
                "doc-section__title" in classes and sec["docs"])
            if ("panel__eyebrow" in classes or title_cls) and not sec["eyebrow"]:
                self._capture = {"kind": "eyebrow", "sec": cur, "depth": len(self._stack), "parts": []}
            elif "section__header" in classes and not sec["has_header"]:
                self._capture = {"kind": "header", "sec": cur, "depth": len(self._stack), "parts": []}

    def handle_data(self, data):
        cap = self._capture
        if cap is not None and len(self._stack) == cap["depth"]:
            cap["parts"].append(data)

    def handle_endtag(self, tag):
        if tag in _VOID or not any(t == tag for t, _ in self._stack):
            return
        while self._stack:
            popped_tag, idx = self._stack[-1]
            cap = self._capture
            if cap is not None and len(self._stack) == cap["depth"]:
                text = _norm("".join(cap["parts"]))
                sec = self.sections[cap["sec"]]
                if cap["kind"] == "eyebrow":
                    sec["eyebrow"] = text
                else:
                    sec["has_header"] = True
                    if not sec["label"]:
                        sec["label"] = text
                self._capture = None
            self._stack.pop()
            if idx is not None:
                self.sections[idx]["end"] = self._offset()
            if popped_tag == tag:
                break

    def close(self):
        super().close()
        for sec in self.sections:
            if sec["end"] is None:
                sec["end"] = len(self.html)


def _parse(html: str, anchors=frozenset()) -> list[dict]:
    parser = _PanelParser(html, anchors)
    parser.feed(html)
    parser.close()
    return parser.sections


def count_sections(html: str) -> tuple[int, int]:
    """(total de <section>, quantas são documentação)."""
    secs = [s for s in _parse(html) if s["kind"] == "painel"]
    return len(secs), sum(1 for s in secs if s["docs"])


def extract_panels(html: str, anchors=frozenset()) -> list[dict]:
    """Uma linha por <section> que não seja documentação, por `.modal-overlay[id]` e por
    elemento cujo id está em `anchors` (âncoras do registry v3), em ordem de abertura.
    Seção de documentação só gera linha quando é âncora (tipo `documentação`)."""
    anchors = frozenset(anchors)
    panels = []
    for s in _parse(html, anchors):
        kind = s["kind"]
        if s["docs"]:
            if s["id"] not in anchors:
                continue
            kind = "documentação"
        panels.append({
            "id": s["id"],
            "kind": kind,
            "eyebrow": s["eyebrow"],
            "modules": s["modules"],
            "label": s["label"],
            "cls": s["cls"],
            "apis": _find_apis(html[s["start"]:s["end"]]),
        })
    return panels


_REGISTRY_RE = re.compile(
    r"""\bid:\s*'([\w-]+)'|\bs\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*\)""")


def parse_registry(text: str) -> list[dict]:
    """Seções de `web/src/nav/registry.ts` (leitura textual, sem executar TS), em ordem:
    [{"module", "section", "label", "anchor"}]. `anchor` = `legacyAnchor`."""
    out, module = [], ""
    for m in _REGISTRY_RE.finditer(text):
        if m.group(1):
            module = m.group(1)
        else:
            out.append({"module": module, "section": m.group(2), "label": m.group(3), "anchor": m.group(4)})
    return out


def registry_dom_anchors(registry: list[dict]) -> set[str]:
    """Âncoras que apontam para um id do `dashboard.html` (as que começam com `/` são páginas)."""
    return {r["anchor"] for r in registry if not r["anchor"].startswith("/")}


_TITLE_RE = re.compile(r"""\btest(?:\.describe)?\(\s*(['"`])(.*?)\1""", re.S)
_TOKEN_RE = re.compile(r"[A-Za-z][\w-]*")
_MODULE_SEL_RE = re.compile(r"""data-module\s*[~|^$*]?=\s*\\?["']?([\w-]+)""")


def extract_specs(spec_dir: Path) -> list[dict]:
    """Arquivos `*.spec.js` (ordenados) com o primeiro título de teste e os tokens citados."""
    specs = []
    for path in sorted(Path(spec_dir).glob("*.spec.js")):
        text = path.read_text(encoding="utf-8", errors="replace")
        m = _TITLE_RE.search(text)
        specs.append({
            "file": path.name,
            "title": _norm(m.group(2)) if m else path.stem,
            "mentions": sorted(set(_TOKEN_RE.findall(text))),
            "routes": _find_apis(text),
            "modules": sorted(set(_MODULE_SEL_RE.findall(text))),
        })
    return specs


_FUNC_START_RE = re.compile(
    r"^ {0,2}(?:(?:async\s+)?function\b|(?:const|let|var)\s+\w+\s*=\s*(?:async\s*)?(?:\(|function\b|\w+\s*=>))")


def _js_blocks(text: str) -> list[str]:
    """Divide o JS em blocos de função de nível superior (heurística por indentação)."""
    blocks: list[list[str]] = [[]]
    for line in text.splitlines():
        if _FUNC_START_RE.match(line):
            blocks.append([])
        blocks[-1].append(line)
    return ["\n".join(b) for b in blocks]


def _block_refs_panel(block: str, panel_id: str) -> bool:
    """O bloco cita o id do painel (string/seletor exato) ou um id filho `id-...`."""
    pat = r"""(?<![\w-])""" + re.escape(panel_id) + r"""(?:-[\w-]*)?(?![\w-])"""
    for m in re.finditer(pat, block):
        before = block[max(0, m.start() - 1):m.start()]
        if before in ("'", '"', "`", "#"):
            return True
    return False


_FUNC_NAME_RE = re.compile(r"^ {0,2}(?:(?:async\s+)?function\s+(\w+)|(?:const|let|var)\s+(\w+)\s*=)")


def _block_name(block: str) -> str:
    m = _FUNC_NAME_RE.match(block.lstrip("\n").split("\n", 1)[0])
    return (m.group(1) or m.group(2)) if m else ""


def attach_js_routes(panels: list[dict], sources: dict[str, str]) -> list[dict]:
    """Atribui rotas /api de blocos JS aos painéis que o bloco (ou uma função que ele
    chama, um salto) referencia pelo id.

    Altera `panels[i]["apis"]` (união ordenada). Devolve as rotas que nenhum bloco
    justificou: [{"route", "files", "module_hint"}], ordenadas.
    `module_hint` (módulos citados no nome do arquivo) é só dica e nunca preenche células de painel. Heurística; ver nota no documento gerado.
    """
    blocks: list[tuple[str, str, str]] = []  # (arquivo, nome, texto)
    for name in sorted(sources):
        for text in _js_blocks(sources[name]):
            blocks.append((name, _block_name(text), text))
    by_name: dict[str, list[str]] = {}
    for _f, bname, text in blocks:
        if bname:
            by_name.setdefault(bname, []).append(text)
    ids = [p for p in panels if p["id"]]
    attributed: set[str] = set()
    found: dict[str, set[str]] = {}
    for fname, bname, text in blocks:
        routes = _find_apis(text)
        if not routes:
            continue
        for r in routes:
            found.setdefault(r, set()).add(fname)
        scope = [text]
        for callee, texts in by_name.items():
            if callee != bname and re.search(r"(?<![\w.])" + re.escape(callee) + r"\s*\(", text):
                scope.extend(texts)
        for p in ids:
            if any(_block_refs_panel(t, p["id"]) for t in scope):
                p["apis"] = sorted(set(p["apis"]) | set(routes))
                attributed.update(routes)
    all_modules = {m for p in panels for m in p.get("modules", ())}
    result = []
    for r, files in sorted(found.items()):
        if r in attributed:
            continue
        stems = {t for f in files for t in re.sub(r"^\d+[a-z]?-", "", f[:-3]).split("-")}
        result.append({"route": r, "files": sorted(files), "module_hint": sorted(stems & all_modules)})
    return result


def extract_page(html: str, file: str, script: str = "") -> dict:
    """Página separada (energy_advisor, thermal_timeline, mini_war_room)."""
    m = re.search(r"<title>(.*?)</title>", html, re.S)
    title = _norm(m.group(1)).split(" · ")[0] if m else Path(file).stem
    return {"file": file, "title": title, "apis": _find_apis(html + "\n" + script)}


def list_api_routes(app) -> list[str]:
    """Regras de app.url_map que começam com /api, ordenadas e sem duplicatas."""
    return sorted({r.rule for r in app.url_map.iter_rules() if r.rule.startswith("/api")})


def _cell(text: str) -> str:
    return text.replace("|", "\\|")


def _code_list(items: list[str]) -> str:
    return "<br>".join(f"`{_cell(i)}`" for i in items) if items else "—"


def _specs_for_panel(panel: dict, specs: list[dict]) -> list[str]:
    """Spec cita o id (ou id filho `id-...`), uma rota atribuída ao painel ou seu data-module."""
    pid = panel["id"]
    routes = set(panel.get("apis", ()))
    modules = set(panel.get("modules", ()))
    hits = []
    for s in specs:
        by_id = bool(pid) and any(t == pid or t.startswith(pid + "-") for t in s.get("mentions", ()))
        by_route = bool(routes & set(s.get("routes", ())))
        by_module = bool(modules & set(s.get("modules", ())))
        if by_id or by_route or by_module:
            hits.append(s["file"])
    return hits


def _specs_for_page(file: str, specs: list[dict]) -> list[str]:
    slug = Path(file).stem.replace("_", "-")
    return [s["file"] for s in specs
            if s["file"].removesuffix(".spec.js") == slug or slug in s.get("mentions", ())]


def _v3_cell(anchor: str, registry) -> str:
    return _code_list([f"{r['module']}/{r['section']}" for r in registry or () if anchor and r["anchor"] == anchor])


def render_markdown(panels, pages, specs, routes, docs_excluded: int | None = None, unassigned=None,
                    registry=None) -> str:
    counts = {k: sum(1 for p in panels if p.get("kind", "painel") == k) for k in KIND_ORDER}
    breakdown = ", ".join(f"{k} {counts[k]}" for k in KIND_ORDER)
    if docs_excluded is not None:
        breakdown += f"; excluídas {docs_excluded} seções de documentação"
    out = [
        "# War Room v3 — lista de paridade e auditoria de timestamps",
        "",
        "> Gerado por `scripts/gen_v3_parity.py` — não edite à mão. "
        "Para regenerar: `python scripts/gen_v3_parity.py > docs/V3_PARITY.md`.",
        "",
        "Uma linha por função do dashboard legado (`/`) e das páginas separadas; "
        "o status v3 de toda linha nasce como `falta` e evolui para `feito` e `testado` "
        "conforme o frontend `/v3` alcança a paridade (spec §10). O status vem de `V3_STATUS` "
        "no gerador.",
        "",
        f"**Regra de seções de documentação:** {DOCS_RULE}",
        "",
        f"**Regra de modais e elementos:** {ROWS_RULE}",
        "",
        f"- Linhas do `dashboard.html`: {len(panels)} ({breakdown})",
        f"- Páginas separadas: {len(pages)}",
        f"- Specs E2E legados: {len(specs)}",
        f"- Rotas `/api`: {len(routes)}",
        "",
        "## Paridade por função",
        "",
        "> **Atenção — vínculos heurísticos, a verificar.** `Rotas de API`: literais `/api/...` do "
        "HTML do painel e dos blocos de função de `static/src/*.js` que citam o id do painel "
        "(ou um id filho `id-...`) ou chamam, num salto, uma função que o cita; célula `—` = nenhuma rota atribuída com segurança (inclui painéis alimentados por dados de `/api/snapshot`; veja "
        "\"Rotas não atribuídas\"). `Spec legado`: specs que citam o id do painel, uma rota "
        "atribuída a ele ou o seu `[data-module=...]` (este último é amplo: vale para todos os "
        "painéis do módulo). `Seção v3`: seções de `web/src/nav/registry.ts` cujo `legacyAnchor` "
        "é esta linha (`módulo/seção`); `—` = nenhuma seção v3 aponta para ela ainda.",
        "",
        "| Módulo | Tipo | Função | Origem | Rotas de API | Spec legado | Seção v3 | Status v3 |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for p in panels:
        cls = f".{p['cls']}" if p.get("cls") else "sem classe"
        func = p["eyebrow"] or p.get("label") or p["id"] or cls
        origin = f"dashboard.html#{p['id']}" if p["id"] else f"dashboard.html (seção sem id: {cls})"
        mods = ", ".join(p["modules"]) if p["modules"] else "—"
        out.append("| " + " | ".join([
            _cell(mods), p.get("kind", "painel"), _cell(func), f"`{_cell(origin)}`", _code_list(p.get("apis", [])),
            _code_list(_specs_for_panel(p, specs)), _v3_cell(p["id"], registry),
            V3_STATUS.get(p["id"], "falta") if p["id"] else "falta"]) + " |")
    for pg in pages:
        out.append("| " + " | ".join([
            "página separada", "página", _cell(pg["title"]), f"`{_cell(pg['file'])}`", _code_list(pg.get("apis", [])),
            _code_list(_specs_for_page(pg["file"], specs)), _v3_cell(pg.get("route", ""), registry), "falta"]) + " |")
    out += ["", "## Specs E2E legados", "", "| Arquivo | Título |", "| --- | --- |"]
    for s in specs:
        out.append(f"| `{_cell(s['file'])}` | {_cell(s['title'])} |")
    out += ["", "## Rotas não atribuídas", "",
            "Rotas `/api` citadas em `static/src/*.js` em blocos que não referenciam nenhum painel "
            "(ou fora dos painéis listados). Nada se perde: precisam de atribuição manual na fase 2.",
            "", "| Rota | Arquivos JS | Módulo provável (pelo nome do arquivo) |", "| --- | --- | --- |"]
    for u in unassigned or []:
        out.append(f"| `{_cell(u['route'])}` | {_code_list(u['files'])} | "
                   f"{', '.join(u.get('module_hint', [])) or '—'} |")
    out += [
        "", "## Rotas", "",
        "Auditoria de timestamps (spec §8): `a auditar` até alguém verificar se a resposta traz "
        "timestamp; sem timestamp, o v3 mostra \"idade desconhecida\".",
        "", "| Rota | Timestamp na resposta |", "| --- | --- |",
    ]
    for r in routes:
        out.append(f"| `{_cell(r)}` | a auditar |")
    return "\n".join(out) + "\n"


def _page_script(html: str) -> str:
    m = re.search(r"""static['"]?,?\s*(?:filename=)?['"]?/?([\w.-]+\.js)|/static/([\w.-]+\.js)""", html)
    name = (m.group(1) or m.group(2)) if m else ""
    path = STATIC_DIR / name
    return path.read_text(encoding="utf-8", errors="replace") if name and path.is_file() else ""


def _import_app():
    sys.path.insert(0, str(ROOT))
    from app import app  # noqa: PLC0415
    return app


def _load_app():
    # app.py roda init_db() no import: nunca tocar o banco real.
    tmp = tempfile.mkdtemp(prefix="v3_parity_")
    atexit.register(shutil.rmtree, tmp, ignore_errors=True)
    os.environ["DB_PATH"] = os.path.join(tmp, "war_room.sqlite")
    os.environ.setdefault("SECRET_KEY", "test-secret-0123456789")
    return _import_app()


def main() -> int:
    html = (TEMPLATES / "dashboard.html").read_text(encoding="utf-8")
    registry = parse_registry(REGISTRY_TS.read_text(encoding="utf-8"))
    _total, docs = count_sections(html)
    pages = []
    for file, route in PAGES:
        page_html = (TEMPLATES / file).read_text(encoding="utf-8")
        pages.append({**extract_page(page_html, file, _page_script(page_html)), "route": route})
    panels = extract_panels(html, anchors=registry_dom_anchors(registry))
    docs_excluded = docs - sum(1 for p in panels if p["kind"] == "documentação")
    sources = {p.name: p.read_text(encoding="utf-8", errors="replace")
               for p in sorted(JS_SRC_DIR.glob("*.js"))}
    unassigned = attach_js_routes(panels, sources)
    md = render_markdown(panels, pages, extract_specs(SPEC_DIR), list_api_routes(_load_app()),
                         docs_excluded=docs_excluded, unassigned=unassigned, registry=registry)
    sys.stdout.write(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
