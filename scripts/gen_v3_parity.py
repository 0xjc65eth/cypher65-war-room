#!/usr/bin/env python3
"""Gera docs/V3_PARITY.md: lista de paridade legado -> War Room v3 (spec §10).

Uso:
    python scripts/gen_v3_parity.py > docs/V3_PARITY.md

Somente stdlib. A saída é determinística (sem timestamps, ordem estável).
Importar app.py só acontece no CLI, com DB_PATH apontando para um diretório
temporário (o import roda init_db()); os pollers só iniciam sob __main__.
"""
from __future__ import annotations

import os
import re
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "templates"
SPEC_DIR = ROOT / "tests" / "e2e"
STATIC_DIR = ROOT / "static"

# (arquivo em templates/, rota pública no legado)
PAGES = (
    ("energy_advisor.html", "/energy-advisor"),
    ("thermal_timeline.html", "/thermal-timeline"),
    ("mini_war_room.html", "/mini-war-room"),
)

DOCS_RULE = (
    "`<section>` com a classe `doc-section` (as 13 subseções `docs-*` dentro de "
    "`#section-docs`) é documentação e não gera linha; `#section-docs` em si "
    "(módulo `docs`) gera uma linha. Toda outra `<section>` do `dashboard.html`, "
    "inclusive as aninhadas e as sem `id`, gera uma linha."
)

_VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
_API_RE = re.compile(r"/api/[A-Za-z0-9_\-./]*[A-Za-z0-9_\-]")


def _find_apis(text: str) -> list[str]:
    return sorted(set(_API_RE.findall(text)))


def _norm(text: str) -> str:
    return " ".join(text.split())


class _PanelParser(HTMLParser):
    """Coleta cada <section> (aninhadas inclusive) em ordem de abertura."""

    def __init__(self, html: str):
        super().__init__(convert_charrefs=True)
        self.html = html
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
        if tag == "section":
            parent = self._current_section()
            own = a.get("data-module", "").split()
            inherited = self.sections[parent]["modules"] if parent is not None else []
            self.sections.append({
                "id": a.get("id", ""),
                "eyebrow": "",
                "label": _norm(a.get("aria-label", "")),
                "modules": own or list(inherited),
                "docs": "doc-section" in classes,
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
            if "panel__eyebrow" in classes and not sec["eyebrow"]:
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


def _parse(html: str) -> list[dict]:
    parser = _PanelParser(html)
    parser.feed(html)
    parser.close()
    return parser.sections


def count_sections(html: str) -> tuple[int, int]:
    """(total de <section>, quantas são documentação)."""
    secs = _parse(html)
    return len(secs), sum(1 for s in secs if s["docs"])


def extract_panels(html: str) -> list[dict]:
    """Uma linha por <section> que não seja documentação, em ordem de abertura."""
    panels = []
    for s in _parse(html):
        if s["docs"]:
            continue
        panels.append({
            "id": s["id"],
            "eyebrow": s["eyebrow"],
            "modules": s["modules"],
            "label": s["label"],
            "cls": s["cls"],
            "apis": _find_apis(html[s["start"]:s["end"]]),
        })
    return panels


_TITLE_RE = re.compile(r"""\btest(?:\.describe)?\(\s*(['"`])(.*?)\1""", re.S)
_TOKEN_RE = re.compile(r"[A-Za-z][\w-]*")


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
        })
    return specs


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


def _specs_for_panel(panel_id: str, specs: list[dict]) -> list[str]:
    if not panel_id:
        return []
    return [s["file"] for s in specs if panel_id in s.get("mentions", ())]


def _specs_for_page(file: str, specs: list[dict]) -> list[str]:
    slug = Path(file).stem.replace("_", "-")
    return [s["file"] for s in specs
            if s["file"].removesuffix(".spec.js") == slug or slug in s.get("mentions", ())]


def render_markdown(panels, pages, specs, routes, docs_excluded: int | None = None) -> str:
    out = [
        "# War Room v3 — lista de paridade e auditoria de timestamps",
        "",
        "> Gerado por `scripts/gen_v3_parity.py` — não edite à mão. "
        "Para regenerar: `python scripts/gen_v3_parity.py > docs/V3_PARITY.md`.",
        "",
        "Uma linha por função do dashboard legado (`/`) e das páginas separadas; "
        "o status v3 de toda linha nasce como `falta` e evolui para `feito` e `testado` "
        "conforme o frontend `/v3` alcança a paridade (spec §10).",
        "",
        f"**Regra de seções de documentação:** {DOCS_RULE}",
        "",
        f"- Linhas de painel (`dashboard.html`): {len(panels)}"
        + (f" (excluídas {docs_excluded} seções de documentação)" if docs_excluded is not None else ""),
        f"- Páginas separadas: {len(pages)}",
        f"- Specs E2E legados: {len(specs)}",
        f"- Rotas `/api`: {len(routes)}",
        "",
        "## Paridade por função",
        "",
        "| Módulo | Função | Origem | Rotas de API | Spec legado | Status v3 |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for p in panels:
        cls = f".{p['cls']}" if p.get("cls") else "sem classe"
        func = p["eyebrow"] or p.get("label") or p["id"] or cls
        origin = f"dashboard.html#{p['id']}" if p["id"] else f"dashboard.html (seção sem id: {cls})"
        mods = ", ".join(p["modules"]) if p["modules"] else "—"
        out.append("| " + " | ".join([
            _cell(mods), _cell(func), f"`{_cell(origin)}`", _code_list(p.get("apis", [])),
            _code_list(_specs_for_panel(p["id"], specs)), "falta"]) + " |")
    for pg in pages:
        out.append("| " + " | ".join([
            "página separada", _cell(pg["title"]), f"`{_cell(pg['file'])}`", _code_list(pg.get("apis", [])),
            _code_list(_specs_for_page(pg["file"], specs)), "falta"]) + " |")
    out += ["", "## Specs E2E legados", "", "| Arquivo | Título |", "| --- | --- |"]
    for s in specs:
        out.append(f"| `{_cell(s['file'])}` | {_cell(s['title'])} |")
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


def _load_app():
    # app.py roda init_db() no import: nunca tocar o banco real.
    os.environ["DB_PATH"] = os.path.join(tempfile.mkdtemp(prefix="v3_parity_"), "war_room.sqlite")
    os.environ.setdefault("SECRET_KEY", "test-secret-0123456789")
    sys.path.insert(0, str(ROOT))
    from app import app  # noqa: PLC0415
    return app


def main() -> int:
    html = (TEMPLATES / "dashboard.html").read_text(encoding="utf-8")
    _total, docs = count_sections(html)
    pages = []
    for file, _route in PAGES:
        page_html = (TEMPLATES / file).read_text(encoding="utf-8")
        pages.append(extract_page(page_html, file, _page_script(page_html)))
    md = render_markdown(extract_panels(html), pages, extract_specs(SPEC_DIR),
                         list_api_routes(_load_app()), docs_excluded=docs)
    sys.stdout.write(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
