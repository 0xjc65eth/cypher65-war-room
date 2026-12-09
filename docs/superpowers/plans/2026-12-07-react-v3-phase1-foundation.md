# War Room v3 — Fase 1 (Fundação) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Servir em `/v3` um frontend React com a casca completa (barra superior, faixa de status com idade dos dados, navegação por grupos → módulos → seções, ⌘K), cliente de API e a lista de paridade gerada, sem mudar o painel atual em `/`.

**Architecture:** App Vite + React 19 + TypeScript em `web/`, compilado para `web/dist/` e servido por um blueprint Flask novo (`routes/v3_routes.py`) com CSP própria sem `'unsafe-inline'` em scripts. Dados vêm das rotas `/api` existentes; a faixa de status lê `/api/snapshot` por polling de 15 s. Seções ainda não migradas mostram um aviso com link para o painel atual.

**Tech Stack:** Vite 6, React 19.2, TypeScript 6, react-router 7, @tanstack/react-query 5, Vitest 3 + @testing-library/react, Playwright (já no repo), Flask + pytest (já no repo).

**Spec:** `docs/superpowers/specs/2026-12-07-react-v3-design.md`

## Global Constraints

- Nenhuma mudança de comportamento em `/` (painel atual) nem no contrato das rotas `/api`.
- Testes nunca chamam API de produção, comando real de dispositivo ou pagamento real (`CLAUDE.md`).
- Telemetria honesta: valor sem timestamp mostra **"idade desconhecida"**; valor velho mostra a idade; nunca número inventado ou interpolado.
- Sem promessa de lucro, prazo de bloco ou ROI em qualquer texto.
- Bundle sem script inline e sem `eval` (compatível com a CSP com nonce da `claude/red-csp-nonce`).
- Visual: fundo `#070808`, superfícies `#111213`/`#1a1b1d`, bordas `#2a2c2e`/`#35373a`, texto `#eaeaea`/`#909296`, marca `#f7931a`, verde `#00c853`, âmbar `#ffb300`, vermelho `#ff1744` (de `static/style.css`). Sem degradês, brilho, vidro fosco, emoji ou cartão com faixa lateral colorida. Números em fonte monoespaçada com unidade. Estado sempre escrito em texto além da cor.
- Copy da interface em pt-BR.
- Versões principais alinhadas ao `mobile/package.json`: React 19.2.x, TypeScript ~6.0.
- Commits no padrão `feat(v3):`, `test(v3):`, `docs(v3):`, `chore(v3):`; nunca push/merge sem ordem humana.

## Review Focus

1. `ts` do snapshot ausente, `null`, `0` ou no futuro (relógio adiantado): mostrar "idade desconhecida" ou "agora", nunca idade negativa nem "há 56 anos". → Task 3.
2. `/api/snapshot` responde 401/500 ou a rede cai: a barra diz "sem conexão" e mantém o último valor com sua idade; nada vira 0 nem some. → Task 5.
3. Recarregar um deep link (`/v3/equipamentos/frota`) devolve o app; um asset inexistente (`/v3/assets/nao-existe.js`) devolve 404, não o `index.html`. → Task 1.
4. Path traversal (`/v3/assets/../../app.py`, `/v3/..%2fapp.py`) devolve 404. → Task 1.
5. `web/dist/` ausente (ninguém rodou o build): `/v3` devolve 503 com instrução clara e `/` continua funcionando. → Task 1.

---

### Task 1: Rota Flask `/v3` com CSP estrita

**Files:**
- Create: `routes/v3_routes.py`
- Modify: `services/security_headers.py` (adicionar `build_v3_csp`)
- Modify: `app.py` (registrar o blueprint junto aos demais `register_blueprint`, ~linha 322)
- Test: `tests/test_v3_routes.py`, `tests/test_security_headers_csp.py` (acrescentar casos)

**Interfaces:**
- Produces: `v3_bp: flask.Blueprint` (url_prefix `/v3`); `build_v3_csp(sentry_dsn=None) -> str`; config `app.config["V3_DIST_DIR"]` (padrão `<repo>/web/dist`). Rotas: `GET /v3` e `GET /v3/<path:subpath>` → `index.html` (fallback de SPA); `GET /v3/assets/<path:filename>` → arquivo de `dist/assets` ou 404.

- [ ] **Step 1: Escrever os testes que falham**

Em `tests/test_v3_routes.py`, com uma fixture que cria `tmp_path/dist/index.html` (conteúdo `<div id="root"></div>`) e `tmp_path/dist/assets/app.js`, e aponta `app.config["V3_DIST_DIR"]` para ela:
```python
def test_v3_index_served(client): r = client.get("/v3"); assert r.status_code == 200 and b'id="root"' in r.data
def test_v3_deep_link_falls_back_to_index(client): assert b'id="root"' in client.get("/v3/equipamentos/frota").data
def test_v3_asset_served(client): assert client.get("/v3/assets/app.js").status_code == 200
def test_v3_missing_asset_is_404(client): assert client.get("/v3/assets/nao-existe.js").status_code == 404
@pytest.mark.parametrize("p", ["/v3/assets/../../app.py", "/v3/assets/..%2f..%2fapp.py"])
def test_v3_traversal_is_404(client, p): assert client.get(p).status_code == 404
def test_v3_missing_build_is_503(client_no_dist): r = client_no_dist.get("/v3"); assert r.status_code == 503 and b"npm --prefix web run build" in r.data
def test_legacy_index_untouched_without_dist(client_no_dist): assert client_no_dist.get("/").status_code == 200
def test_v3_csp_has_no_unsafe_inline_script(client):
    csp = client.get("/v3").headers["Content-Security-Policy"]
    script = [d for d in csp.split(";") if d.strip().startswith("script-src")][0]
    assert "'unsafe-inline'" not in script and "'self'" in script
def test_legacy_csp_unchanged(client): assert client.get("/").headers["Content-Security-Policy"] == build_csp(None)
```
Em `tests/test_security_headers_csp.py`: `build_v3_csp()` tem `script-src 'self'` exato, sem jsdelivr; com DSN válido acrescenta `SENTRY_SDK_ORIGIN` em script-src e a origem de ingest em connect-src; com DSN malformado é idêntica a `build_v3_csp()`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `SECRET_KEY=test-secret-0123456789 python -m pytest tests/test_v3_routes.py tests/test_security_headers_csp.py -q`
Expected: FAIL (`ModuleNotFoundError: routes.v3_routes` / `ImportError: build_v3_csp`).

- [ ] **Step 3: Implementar**

`build_v3_csp` reaproveita `sentry_ingest_origin`; base: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'`. O blueprint usa `flask.send_from_directory` (que já rejeita traversal) e define o header `Content-Security-Policy` na resposta antes do `after_request` global (que usa `setdefault`, então não sobrescreve). `index.html` com `Cache-Control: no-store`; assets com nome hasheado, `max-age=31536000, immutable`. O 503 é texto simples: `v3 não compilado. Rode: npm --prefix web ci && npm --prefix web run build`.

- [ ] **Step 4: Rodar e ver passar**

Mesmo comando do Step 2. Expected: PASS. Depois a suíte completa do `CLAUDE.md` (pytest com `--cov-fail-under=80`) e o flake8.

- [ ] **Step 5: Commit**

```bash
git add routes/v3_routes.py services/security_headers.py app.py tests/test_v3_routes.py tests/test_security_headers_csp.py
git commit -m "feat(v3): serve /v3 SPA from web/dist with strict CSP"
```

---

### Task 2: Projeto `web/` (Vite + React + TS + Vitest)

**Files:**
- Create: `web/package.json`, `web/package-lock.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/test/setup.ts`, `web/src/App.test.tsx`, `web/.gitignore` (`dist/`, `node_modules/`)
- Modify: `.github/workflows/ci.yml` (job novo `v3-web`)

**Interfaces:**
- Produces: scripts `npm --prefix web run dev|build|test|typecheck|lint`; `base: '/v3/'`; proxy de dev `/api` → `process.env.VITE_API_TARGET ?? 'http://127.0.0.1:8765'`; `App` exportado de `web/src/App.tsx`, montado em `#root`.

- [ ] **Step 1: Teste que falha** — `App.test.tsx`: renderizar `<App />` e esperar `getByRole('banner')` contendo o texto `CYPHER65`.
- [ ] **Step 2: Rodar e ver falhar** — `npm --prefix web test -- --run` → FAIL (projeto inexistente).
- [ ] **Step 3: Criar o projeto** com as versões do Tech Stack; `App` mínimo com `<header>CYPHER65 WAR ROOM</header>`. `vite build` não pode gerar script inline (`build.modulePreload.polyfill: false`).
- [ ] **Step 4: Verificar**
  - `npm --prefix web test -- --run` → PASS
  - `npm --prefix web run typecheck` → sem erros
  - `npm --prefix web run build` e `grep -L "<script>" web/dist/index.html` → lista o arquivo (nenhum script inline)
  - Com o build pronto, `pytest tests/test_v3_routes.py` continua verde.
- [ ] **Step 5: Job de CI `v3-web`** — Node 20, `npm ci`, typecheck, test, build, com `working-directory: web`. Não alterar os jobs existentes.
- [ ] **Step 6: Commit** — `chore(v3): scaffold web/ with Vite, React 19 and Vitest`

---

### Task 3: Tokens visuais e o componente `Reading` (valor + idade)

**Files:**
- Create: `web/src/theme/tokens.css`, `web/src/theme/base.css`, `web/src/telemetry/freshness.ts`, `web/src/telemetry/freshness.test.ts`, `web/src/ui/Reading.tsx`, `web/src/ui/Reading.test.tsx`

**Interfaces:**
- Produces:
  - `type FreshState = 'live' | 'stale' | 'unknown'`
  - `freshness(observedAtSec: number | null | undefined, nowMs: number, staleAfterSec?: number): { state: FreshState; ageSec: number | null }` — `staleAfterSec` padrão `45` (3 ciclos de 15 s).
  - `formatAge(ageSec: number | null): string`
  - `<Reading label: string; value: string | null; unit?: string; observedAtSec?: number | null; nowMs?: number />`

- [ ] **Step 1: Testes que falham** (`freshness.test.ts`), com `now = 1_800_000_000_000`:
```ts
expect(freshness(1_800_000_000 - 4, now)).toEqual({ state: 'live', ageSec: 4 })
expect(freshness(1_800_000_000 - 840, now)).toEqual({ state: 'stale', ageSec: 840 })
expect(freshness(null, now)).toEqual({ state: 'unknown', ageSec: null })
expect(freshness(0, now)).toEqual({ state: 'unknown', ageSec: null })
expect(freshness(1_800_000_000 + 30, now)).toEqual({ state: 'live', ageSec: 0 })   // relógio adiantado
expect(formatAge(4)).toBe('há 4 s'); expect(formatAge(840)).toBe('há 14 min')
expect(formatAge(7200)).toBe('há 2 h'); expect(formatAge(0)).toBe('agora')
expect(formatAge(null)).toBe('idade desconhecida')
```
`Reading.test.tsx`: com `value={null}` mostra `—` e não mostra `0`; com estado `stale` mostra o texto `desatualizado` e a idade; com `observedAtSec` ausente mostra `idade desconhecida`.
- [ ] **Step 2: Rodar e ver falhar** — `npm --prefix web test -- --run src/telemetry src/ui` → FAIL.
- [ ] **Step 3: Implementar.** `formatAge`: `<1` → `agora`; `<60` → `há N s`; `<3600` → `há N min` (floor); senão `há N h`. Tokens com as cores dos Global Constraints como variáveis CSS; fontes Space Grotesk (texto) e JetBrains Mono (números) via `<link>` do Google Fonts no `index.html`, sem `@import` inline.
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Commit** — `feat(v3): add freshness model and Reading component`

---

### Task 4: Cliente de API e `useSnapshot`

**Files:**
- Create: `web/src/api/session.ts`, `web/src/api/client.ts`, `web/src/api/types.ts`, `web/src/api/useSnapshot.ts`, `web/src/api/client.test.ts`, `web/src/api/useSnapshot.test.tsx`

**Interfaces:**
- Consumes: nada das tasks anteriores.
- Produces:
  - `getAuthToken(): string | null` — lê a sessão que o painel atual já grava em `localStorage['_cypher65_auth_session']` (ver `static/src/38-billing-auth.js`), devolve o token se não expirado; `try/catch` em todo acesso ao storage.
  - `class ApiError extends Error { status: number }`
  - `apiGet<T>(path: string, init?: RequestInit): Promise<T>` — `fetch` same-origin, `Authorization: Bearer <token>` quando houver; status não-2xx lança `ApiError`.
  - `type Snapshot` em `types.ts`: só os campos usados na fase 1 (`ts`, `worker`, `pool`, `network` com `stale`, `btc_price`), copiados de `services/snapshot_assembly.py:_build_snapshot` e do tipo equivalente em `mobile/src/types/index.ts`.
  - `POLL_MS = 15000`; `useSnapshot(): { data?: Snapshot; error?: ApiError | Error; lastOkAtMs: number | null }` via React Query com `refetchInterval: POLL_MS` e `placeholderData` mantendo o último valor bom.

- [ ] **Step 1: Testes que falham** — `client.test.ts` (fetch mockado): envia `Authorization` só quando a sessão existe e não expirou; storage que lança exceção → sem header, sem quebrar; 500 → `ApiError` com `status === 500`. `useSnapshot.test.tsx`: depois de uma resposta boa seguida de erro, `data` continua com o valor anterior e `error` está preenchido.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Commit** — `feat(v3): typed API client sharing the legacy session, snapshot polling`

---

### Task 5: Casca: barra superior, faixa de status, navegação

**Files:**
- Create: `web/src/nav/registry.ts`, `web/src/nav/registry.test.ts`, `web/src/shell/TopBar.tsx`, `web/src/shell/StatusStrip.tsx`, `web/src/shell/ModuleNav.tsx`, `web/src/shell/SectionTabs.tsx`, `web/src/shell/PendingSection.tsx`, `web/src/shell/Shell.tsx`, `web/src/shell/Shell.test.tsx`
- Modify: `web/src/App.tsx` (rotas)

**Interfaces:**
- Consumes: `Reading`, `freshness`, `formatAge` (Task 3); `useSnapshot`, `ApiError` (Task 4).
- Produces:
  - `type Section = { id: string; label: string; legacyAnchor: string }`
  - `type Module = { id: string; label: string; group: 'operacao' | 'analise' | 'gestao' | 'referencia'; sections: Section[] }`
  - `MODULES: Module[]` — exatamente a tabela da seção 6 do spec, nesta ordem e com estes ids: `painel`, `carteira`, `equipamentos`, `eventos`, `analise`, `modelos`, `hash-market`, `alugueis`, `alertas`, `automacoes`, `administracao`, `documentacao`, `aprender`, `suporte`. `legacyAnchor` = o `id` do `<section>` correspondente em `templates/dashboard.html` (ex.: `alerts-panel`), ou a rota da página separada (`/energy-advisor`, `/thermal-timeline`).
  - `findSection(moduleId: string, sectionId?: string): { module: Module; section: Section } | null`
  - Rotas: `/v3` → redireciona para `/v3/painel`; `/v3/:moduleId/:sectionId?`; módulo desconhecido → página "Seção não encontrada" com link para `/v3/painel`.

- [ ] **Step 1: Testes que falham**
  - `registry.test.ts`: 14 módulos com os ids acima; cada módulo tem ≥1 seção; ids de seção únicos dentro do módulo; `Equipamentos` contém seções com rótulos `Energy Advisor` e `Thermal Timeline`.
  - `Shell.test.tsx` (snapshot e rota mockados):
    - em `/v3/alertas` o título do módulo é `Alertas` e a aba ativa tem `aria-selected="true"`;
    - seção não migrada mostra `Ainda no painel atual` com link para `/#alerts-panel`;
    - com `ts` de 840 s atrás a barra mostra `há 14 min` e `desatualizado`;
    - com `useSnapshot` em erro depois de um sucesso, a barra mostra `sem conexão` e o último hashrate continua visível;
    - grupos aparecem como `Operação`, `Análise e mercado`, `Gestão`, `Referência`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.** Faixa de status com veredito numa linha, hashrate, workers ativos, temperatura máxima e última share, cada um com `Reading`. Navegação lateral por grupo que vira lista empilhada em tela de celular (sem menu fixo nem `100vh`); abas de seção com `role="tablist"` e setas do teclado.
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Commit** — `feat(v3): app shell with status strip, module registry and section tabs`

---

### Task 6: Barra de comando ⌘K

**Files:**
- Create: `web/src/shell/CommandPalette.tsx`, `web/src/shell/CommandPalette.test.tsx`
- Modify: `web/src/shell/Shell.tsx`, `web/src/shell/TopBar.tsx`

**Interfaces:**
- Consumes: `MODULES` (Task 5).
- Produces: `<CommandPalette open: boolean; onClose(): void />`; `searchCommands(q: string): Array<{ moduleId: string; sectionId: string; label: string }>` — busca sem acento e sem diferenciar maiúsculas em rótulos de módulo e seção.

- [ ] **Step 1: Testes que falham** — `searchCommands('alert')` e `searchCommands('ALERT')` incluem o módulo `Alertas`; `searchCommands('analise')` encontra `Análise` (sem acento); `searchCommands('thermal')` encontra `Thermal Timeline`; `searchCommands('')` devolve todas as seções. Interação: `Ctrl+K` e `Meta+K` abrem; `Esc` fecha e devolve o foco ao botão ⌘K; setas mudam a opção ativa (`aria-activedescendant`); `Enter` navega para `/v3/<modulo>/<secao>`; o atalho não abre quando o foco está num `<input>` ou `<textarea>` de outra parte da página.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** como `role="dialog"` com `aria-modal`, campo com `role="combobox"` e lista `role="listbox"`. Nesta fase o ⌘K só navega; comandos que agem em máquina ficam para fases futuras.
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Commit** — `feat(v3): command palette for module and section navigation`

---

### Task 7: Lista de paridade e auditoria de timestamps

**Files:**
- Create: `scripts/gen_v3_parity.py`, `tests/test_gen_v3_parity.py`, `tests/fixtures/v3_parity/mini_dashboard.html`, `docs/V3_PARITY.md` (gerado)

**Interfaces:**
- Produces: `extract_panels(html: str) -> list[dict]` (chaves `id`, `eyebrow`, `modules`); `extract_specs(spec_dir: Path) -> list[dict]` (chaves `file`, `title`); `list_api_routes(app) -> list[str]` (regras de `app.url_map` que começam com `/api`, ordenadas, sem duplicatas); `render_markdown(panels, pages, specs, routes) -> str`. CLI: `python scripts/gen_v3_parity.py > docs/V3_PARITY.md`.

- [ ] **Step 1: Testes que falham** — com a fixture (3 `<section>` com `data-module` e `<h2 class="panel__eyebrow">`): `extract_panels` devolve os 3 `id`s em ordem, com `eyebrow` sem espaços sobrando e `modules` separado por espaço (`"analysis fleet"` → `["analysis", "fleet"]`); `render_markdown` gera uma tabela com as colunas `Módulo | Função | Origem | Rotas de API | Spec legado | Status v3` e toda linha com status `falta`; a seção "Rotas" tem a coluna `Timestamp na resposta` com valor `a auditar`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** com `html.parser` da stdlib (sem dependência nova). Páginas separadas (`energy_advisor.html`, `thermal_timeline.html`, `mini_war_room.html`) entram como linhas próprias.
- [ ] **Step 4: Rodar e ver passar; gerar o arquivo** — `python scripts/gen_v3_parity.py > docs/V3_PARITY.md`. Conferir que o número de linhas de painel é igual a `grep -c '<section' templates/dashboard.html` menos as seções de documentação, e que aparecem os 53 arquivos de `tests/e2e/`.
- [ ] **Step 5: Commit** — `docs(v3): generate parity checklist and timestamp audit skeleton`

---

### Task 8: E2E do v3

**Files:**
- Create: `playwright.v3.config.js`, `tests/e2e-v3/shell.spec.js`, `tests/e2e-v3/fixtures/snapshot-fresh.json`, `tests/e2e-v3/fixtures/snapshot-stale.json`
- Modify: `package.json` (script `test:e2e:v3`), `.github/workflows/ci.yml` (job `v3-web` ganha build + boot do app + `npm run test:e2e:v3`, no mesmo molde do job `e2e`)

**Interfaces:**
- Consumes: tudo das Tasks 1–6.

- [ ] **Step 1: Specs que falham** — com `/api/snapshot` interceptado por `page.route` usando as fixtures (nenhuma chamada externa):
  - `/v3` carrega e redireciona para `/v3/painel`, sem nenhum evento `securitypolicyviolation` (escutar via `page.addInitScript`);
  - cada um dos 14 módulos abre pela navegação lateral e mostra seu título;
  - `Ctrl+K`, digitar `alert`, `Enter` → URL `/v3/alertas`;
  - recarregar em `/v3/equipamentos` mantém a tela;
  - fixture velha → faixa mostra `desatualizado` e a idade;
  - `/api/snapshot` respondendo 500 → `sem conexão`;
  - axe sem violações `serious`/`critical` na casca (injetar axe via `page.evaluate`, como a branch `red-csp-nonce` já faz no spec de acessibilidade);
  - projeto `mobile-chrome` (375×812): navegação empilhada, sem rolagem horizontal (`document.documentElement.scrollWidth <= 375`).
- [ ] **Step 2: Rodar e ver falhar** — `npm --prefix web run build && npx playwright test -c playwright.v3.config.js` com o servidor sem poller (mesmo método do relatório V2: importar `app` sem `__main__`).
- [ ] **Step 3: Ajustar o que faltar nas tasks anteriores até passar.**
- [ ] **Step 4: Rodar a regressão completa** — pytest com cobertura, `node --test tests/test_app_js_core.js`, flake8, `npm --prefix web test -- --run`, e o E2E legado `PORT=8766 bash run-e2e.sh --file=dashboard.spec.js` (o painel atual não pode mudar).
- [ ] **Step 5: Commit** — `test(v3): Playwright coverage for the v3 shell`

---

## Fora desta fase (registrado para não se perder)

- Migração de qualquer seção real (fases 2–5 do spec).
- Densidade fazenda, papel investidor e mapeamento de papéis (spec §7): a casca já recebe o seletor nas fases seguintes.
- Build do `web/` no Dockerfile / Render: só quando `/v3` for virar padrão (fase 5).
