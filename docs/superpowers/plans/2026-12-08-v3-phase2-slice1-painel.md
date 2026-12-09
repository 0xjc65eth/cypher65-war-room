# v3 Fase 2 · Fatia 1 — Painel com dados reais (somente leitura)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A primeira tela real do v3. O módulo Painel (`/v3/painel/*`) passa a mostrar o console da operação a partir de `/api/snapshot`, em vez do aviso "Ainda no painel atual".

**Architecture:** Isto é o pré-requisito da revisão final da fase 1. O relógio de 1 s sai do Shell e vai para um contexto, então só os componentes que mostram idade são redesenhados a cada segundo. O Painel consome o `useSnapshot` existente. Não há API nova e não há botão que age em máquina, carteira, automação ou pagamento.

**Tech Stack:** React 19, TypeScript, react-query, Vitest, Playwright (já em `web/` e `tests/e2e-v3/`).

**Spec:** `docs/superpowers/specs/2026-12-07-react-v3-design.md` (§5 linguagem visual, §6 Painel, §8 telemetria honesta, §9 operações, §11 testes). Backlog da fase 1: `docs/superpowers/notes/2026-12-07-v3-phase1-review-ledger.md`.

## Global Constraints

- Telemetria honesta. Cada leitura carrega a idade da própria fonte, como no `deriveStatus` da fase 1:
  - `worker.stale`/`_stale` força o estado desatualizado.
  - Sem horário, mostra "idade desconhecida".
  - Sem valor, mostra "—" ou "sem valor".
  - Com erro de conexão, mostra "última leitura" e nunca "ao vivo".
  - Nunca inventa, interpola nem projeta um número.
- Somente leitura. Nenhum botão chama rota que muda estado (POST/PUT/DELETE) nem comando de dispositivo, Auto-Pilot, aluguel, carteira ou pagamento.
- O painel atual em `/` e o contrato `/api` não mudam.
- Visual (spec §5): instrumento em vez de cartões.
  - Grade alinhada, linhas finas, números em fonte monoespaçada com unidade, estado escrito em texto além da cor.
  - Sem degradê, brilho, vidro fosco, emoji nem cartão com faixa lateral colorida.
  - Usar os tokens de `web/src/theme/tokens.css`.
- Copy em pt-BR. Sem promessa de lucro, prazo de bloco ou ROI.
- Funciona em 375 px, sem rolagem horizontal.
- Commits no padrão `feat(v3):`/`fix(v3):`/`test(v3):`, com trailer Co-Authored-By. Sem push.

## Review Focus

1. `worker` ausente (tenant nomeado) ou `all_workers` vazio: mostrar "—" e o motivo, nunca 0 inventado.
2. `network.stale` ou `pool.stale`: leitura marcada como desatualizada, mesmo com o `ts` do snapshot fresco.
3. Erro de conexão depois de sucesso: os valores ficam, com "última leitura" e a idade.
4. O relógio de 1 s não redesenha o Painel inteiro. Teste: um componente sem idade não renderiza de novo a cada tick.
5. Tabela de workers com 0, 1 e 200 linhas; nomes longos não estouram 375 px.

---

### Task 1: Relógio em contexto

**Files:** Create `web/src/shell/clock.tsx` (+ test). Modify `Shell.tsx`, `TopBar.tsx`, `StatusStrip.tsx` e o que mais consumir `nowMs`.

**Interfaces:** Produces `ClockProvider` (1 s) e `useNowMs(): number`. Só quem chama `useNowMs` redesenha a cada tick.

- [ ] Teste que falha: um filho do Shell que não usa `useNowMs` renderiza uma vez, contado com um spy de render, em 3 ticks com fake timers; o TopBar continua avançando a idade.
- [ ] Implementar e passar todos os testes existentes (97).
- [ ] Commit `refactor(v3): move 1 s clock into a context so only age readers re-render`.

### Task 2: Painel — console da operação

**Files:**
- Create `web/src/modules/painel/` com `PainelConsole.tsx`, `derive.ts` e testes.
- Modify o roteamento para que `/v3/painel/console` renderize `PainelConsole`.
- Modify `/v3/painel/cotacoes`, que vira a faixa de cotações do mesmo arquivo.
- `/v3/painel/evidencia` continua `PendingSection`.
- Fixture E2E e spec: `tests/e2e-v3/painel.spec.js`.

**Interfaces:**
- Consumes `useSnapshot()`, `freshness`/`formatAge`, `Reading` e `useNowMs`.
- Produces `derivePainel(snapshot, {connectionError}) → { cotacoes: Reading[], kpis: Reading[], workers: WorkerRow[] }`. Cada `Reading` traz `{label, value, unit, observedAtSec, forceStale?, lastKnown?}`.

Conteúdo, com origem no legado `templates/dashboard.html:231-…` e `static/src/39b-dashboard.js:221-…`:
- **Cotações:** preço BTC/USD (`btc_price`), altura da rede e dificuldade (`network`). `network.stale` força o estado desatualizado.
- **KPIs do worker:** hashrate, melhor share, workers observados, última share (`worker`, `all_workers`).
- **Tabela de workers da pool:** nome, hashrate e última share. Cada linha mostra a própria idade. A tabela é ordenável por coluna, só com teclado e clique, sem ação na máquina.
- Quando não houver worker no escopo, mostrar uma linha de texto honesta, sem números.

- [ ] Testes unitários que falham, cobrindo os 5 itens do Review Focus mais o caso feliz.
- [ ] Implementar.
- [ ] Spec E2E com fixture via `page.route`: abre `/v3/painel/console`, vê os valores da fixture e as idades, marca a fixture velha como desatualizada, e passa no axe sem violações serious/critical e em 375 px.
- [ ] Atualizar `docs/V3_PARITY.md` rodando o gerador. Se o gerador não suportar status, registrar à mão a linha `operation-console` como `feito` (spec §10: só vira `testado` com spec E2E do v3, que esta task entrega). Documentar no relatório.
- [ ] Commit `feat(v3): Painel console with honest per-source readings (read-only)`.
