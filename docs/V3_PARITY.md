# War Room v3 — lista de paridade e auditoria de timestamps

> Gerado por `scripts/gen_v3_parity.py` — não edite à mão. Para regenerar: `python scripts/gen_v3_parity.py > docs/V3_PARITY.md`.

Uma linha por função do dashboard legado (`/`) e das páginas separadas; o status v3 de toda linha nasce como `falta` e evolui para `feito` e `testado` conforme o frontend `/v3` alcança a paridade (spec §10). O status vem de `V3_STATUS` no gerador.

**Regra de seções de documentação:** `<section>` com a classe `doc-section` (as 13 subseções `docs-*` dentro de `#section-docs`) é documentação e não gera linha, exceto quando é `legacyAnchor` de uma seção v3 em `web/src/nav/registry.ts` (tipo `documentação`); `#section-docs` em si (módulo `docs`) gera uma linha. Toda outra `<section>` do `dashboard.html`, inclusive as aninhadas e as sem `id`, gera uma linha (tipo `painel`).

**Regra de modais e elementos:** Além das `<section>`: todo elemento `.modal-overlay` com `id` gera uma linha do tipo `modal` (Auto-Pilot, pagamentos, carteira, login etc. — spec §9: cada operação real precisa de linha e E2E próprio), e todo outro elemento que seja `legacyAnchor` de uma seção v3 gera uma linha do tipo `elemento`. Módulo de modal/elemento = o `data-module` do próprio elemento ou o herdado da linha que o contém; `—` quando não há.

- Linhas do `dashboard.html`: 64 (painel 49, modal 13, elemento 1, documentação 1; excluídas 12 seções de documentação)
- Páginas separadas: 3
- Specs E2E legados: 53
- Rotas `/api`: 189

## Paridade por função

> **Atenção — vínculos heurísticos, a verificar.** `Rotas de API`: literais `/api/...` do HTML do painel e dos blocos de função de `static/src/*.js` que citam o id do painel (ou um id filho `id-...`) ou chamam, num salto, uma função que o cita; célula `—` = nenhuma rota atribuída com segurança (inclui painéis alimentados por dados de `/api/snapshot`; veja "Rotas não atribuídas"). `Spec legado`: specs que citam o id do painel, uma rota atribuída a ele ou o seu `[data-module=...]` (este último é amplo: vale para todos os painéis do módulo). `Seção v3`: seções de `web/src/nav/registry.ts` cujo `legacyAnchor` é esta linha (`módulo/seção`); `—` = nenhuma seção v3 aponta para ela ainda.

| Módulo | Tipo | Função | Origem | Rotas de API | Spec legado | Seção v3 | Status v3 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| dashboard | painel | operation-console | `dashboard.html#operation-console` | `/api/axe-fleet/devices` | `accessibility.spec.js`<br>`auth.spec.js`<br>`braiins-detector.spec.js`<br>`dashboard.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal-console.spec.js`<br>`topbar-responsive.spec.js` | `painel/console`<br>`painel/cotacoes` | falta |
| dashboard | painel | Cotações | `dashboard.html (seção sem id: .console-market-strip)` | — | — | — | falta |
| dashboard | painel | .console-performance | `dashboard.html (seção sem id: .console-performance)` | — | — | — | falta |
| dashboard | painel | Contexto da rede Bitcoin | `dashboard.html (seção sem id: .console-market-strip)` | — | — | — | falta |
| dashboard, analysis | painel | operational-overview | `dashboard.html#operational-overview` | `/api/axe-fleet/health` | `auth.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`terminal-console.spec.js`<br>`webln.spec.js` | `painel/estado` | testado |
| analysis, fleet | painel | Worker fleet | `dashboard.html#section-fleet` | — | `agent-revoke.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`braiins-detector.spec.js`<br>`dashboard.spec.js`<br>`fleet-agentless-manual-add.spec.js`<br>`operational-evidence-states.spec.js`<br>`webln.spec.js` | `equipamentos/frota` | testado |
| fleet | painel | raio-x | `dashboard.html#raio-x` | — | `agent-revoke.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`braiins-detector.spec.js`<br>`dashboard.spec.js`<br>`fleet-agentless-manual-add.spec.js`<br>`operational-evidence-states.spec.js` | `equipamentos/raio-x` | testado |
| analysis | painel | TELEMETRIA DO WORKER | `dashboard.html#hero-worker` | `/api/snapshot` | `comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-metrics-pagination.spec.js`<br>`market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js`<br>`wallet-identity.spec.js`<br>`webln.spec.js` | `analise/worker` | testado |
| analysis | painel | DIAGNÓSTICOS | `dashboard.html#command-center-panel` | — | `dashboard.spec.js`<br>`operational-evidence-states.spec.js`<br>`webln.spec.js` | `analise/diagnosticos` | testado |
| analysis | painel | POOL / CONTEXTO | `dashboard.html#pool-overview` | `/api/snapshot` | `comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-metrics-pagination.spec.js`<br>`market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js`<br>`wallet-identity.spec.js`<br>`webln.spec.js` | `analise/pool` | testado |
| wallet | painel | CONTA | `dashboard.html#account-panel` | — | — | `carteira/conta`<br>`carteira/identidade`<br>`carteira/upgrade-btc` | testado |
| analysis | painel | REDE BITCOIN | `dashboard.html#network-panel` | — | `dashboard.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`terminal-console.spec.js`<br>`webln.spec.js` | `analise/rede` | testado |
| analysis | painel | HALVING | `dashboard.html#halving-panel` | — | `dashboard.spec.js`<br>`operational-evidence-states.spec.js`<br>`webln.spec.js` | `analise/halving` | testado |
| analysis | painel | TAXAS / SAT/VB | `dashboard.html#fees-panel` | — | `dashboard.spec.js`<br>`operational-evidence-states.spec.js`<br>`webln.spec.js` | `analise/taxas` | testado |
| analysis | painel | CENÁRIOS / ESTIMATIVAS | `dashboard.html#profit-panel` | — | `dashboard.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`webln.spec.js` | `analise/cenarios` | testado |
| analysis | painel | PARTICIPAÇÃO NA REDE | `dashboard.html#gauge-panel` | — | `dashboard.spec.js`<br>`operational-evidence-states.spec.js`<br>`webln.spec.js` | `analise/participacao` | testado |
| analysis | painel | MARCOS | `dashboard.html#milestones-panel` | — | `dashboard.spec.js`<br>`operational-evidence-states.spec.js`<br>`webln.spec.js` | `analise/marcos` | testado |
| probability | painel | MODELO DE BLOCO | `dashboard.html#block-hunt-panel` | — | `dashboard.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js` | `modelos/modelo-de-bloco` | testado |
| market | painel | HASH MARKET · SHA-256 | `dashboard.html#market-panel` | `/api/market/trend`<br>`/api/snapshot` | `comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-metrics-pagination.spec.js`<br>`market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js`<br>`wallet-identity.spec.js` | `hash-market/mercado` | testado |
| market | painel | COMPARAÇÃO / CENÁRIOS | `dashboard.html#decision-matrix-panel` | — | `dashboard.spec.js`<br>`market-affiliate.spec.js` | `hash-market/matriz` | testado |
| rentals | painel | ALUGUÉIS / DESEMPENHO | `dashboard.html#rentals-panel` | `/api/market/trend`<br>`/api/push/subscribe`<br>`/api/push/vapid-key`<br>`/api/rentals`<br>`/api/rentals/export`<br>`/api/rentals/rig/blacklist`<br>`/api/snapshot`<br>`/api/stream` | `admin-audit.spec.js`<br>`comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-metrics-pagination.spec.js`<br>`market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`rentals-accepted-restored.spec.js`<br>`rentals-accepted.spec.js`<br>`rentals-analysis-csv.spec.js`<br>`rentals-avoid.spec.js`<br>`rentals-currency-units.spec.js`<br>`rentals-evidence.spec.js`<br>`rentals-load-error.spec.js`<br>`rentals-toolbar.spec.js`<br>`rentals.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js`<br>`wallet-identity.spec.js` | `alugueis/desempenho` | falta |
| rentals | painel | rentals-evidence | `dashboard.html#rentals-evidence` | `/api/push/subscribe`<br>`/api/push/vapid-key`<br>`/api/rentals`<br>`/api/rentals/detail`<br>`/api/rentals/export`<br>`/api/rentals/rig/blacklist`<br>`/api/stream` | `admin-audit.spec.js`<br>`comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`rentals-accepted-restored.spec.js`<br>`rentals-accepted.spec.js`<br>`rentals-analysis-csv.spec.js`<br>`rentals-avoid.spec.js`<br>`rentals-currency-units.spec.js`<br>`rentals-evidence.spec.js`<br>`rentals-load-error.spec.js`<br>`rentals-toolbar.spec.js`<br>`rentals.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js` | `alugueis/evidencia` | falta |
| automations | painel | ASSISTENTE / MINERAÇÃO | `dashboard.html#ai-operator-panel` | `/api/snapshot` | `alert-center-tabs.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`auto-pilot-dryrun.spec.js`<br>`automations-arm.spec.js`<br>`comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-metrics-pagination.spec.js`<br>`market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js`<br>`wallet-identity.spec.js` | `automacoes/assistente` | falta |
| automations | painel | AUTOMAÇÕES / ORIENTAÇÕES | `dashboard.html#ap-advisory-panel` | — | `alert-center-tabs.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`auto-pilot-dryrun.spec.js`<br>`automations-arm.spec.js`<br>`dashboard.spec.js` | `automacoes/orientacoes` | falta |
| automations | painel | AUTOMAÇÕES / SIMULAÇÃO | `dashboard.html#ap-dryrun-panel` | — | `alert-center-tabs.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`auto-pilot-dryrun.spec.js`<br>`automations-arm.spec.js`<br>`dashboard.spec.js` | `automacoes/simulacao` | falta |
| — | modal | 🛡 ARMAR AUTO-PILOT | `dashboard.html#ap-arm-modal` | `/api/auto-pilot/autonomous` | `automations-arm.spec.js` | — | falta |
| — | modal | 🤖 LIGAR EXECUÇÃO AUTÔNOMA | `dashboard.html#ap-auto-modal` | `/api/auto-pilot/recommendations`<br>`/api/auto-pilot/recommendations/audit` | `auto-pilot-advisory.spec.js`<br>`operational-evidence-states.spec.js` | — | falta |
| fleet | painel | DISPOSITIVOS / SHA-256 | `dashboard.html#axe-fleet-panel` | `/api/market/trend`<br>`/api/snapshot` | `agent-revoke.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`braiins-detector.spec.js`<br>`comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-agentless-manual-add.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-metrics-pagination.spec.js`<br>`market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js`<br>`wallet-identity.spec.js` | `equipamentos/telemetria`<br>`equipamentos/dispositivos` | testado |
| alerts | painel | EVENTOS / SHARES | `dashboard.html#events-panel` | — | — | `alertas/eventos` | testado |
| analysis | painel | POOL / RANKING | `dashboard.html#leaderboard-panel` | — | `dashboard.spec.js`<br>`operational-evidence-states.spec.js`<br>`webln.spec.js` | `analise/ranking` | testado |
| live | painel | SHARES / ATIVIDADE | `dashboard.html#timeline-panel` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal.spec.js` | `eventos/shares` | testado |
| fleet | painel | AGENTE LOCAL / TAILSCALE | `dashboard.html#remote-panel` | — | `agent-revoke.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`braiins-detector.spec.js`<br>`dashboard.spec.js`<br>`fleet-agentless-manual-add.spec.js`<br>`operational-evidence-states.spec.js` | `equipamentos/agente-local` | testado |
| alerts | painel | ALERTAS / OPERAÇÃO | `dashboard.html#alerts-panel` | — | — | `alertas/alertas` | falta |
| admin | painel | ADMINISTRAÇÃO | `dashboard.html#admin-panel` | `/api/admin/analytics`<br>`/api/admin/conversion`<br>`/api/admin/degradation-rate`<br>`/api/admin/docs-feedback`<br>`/api/admin/error-rate`<br>`/api/admin/pool-metrics`<br>`/api/admin/rentals/accepted-recos`<br>`/api/admin/sessions` | `admin-analytics.spec.js`<br>`admin-audit.spec.js`<br>`conversion-admin.spec.js`<br>`operational-evidence-states.spec.js` | `administracao/administracao` | testado |
| admin | painel | admin-analytics | `dashboard.html#admin-analytics` | `/api/admin/analytics`<br>`/api/admin/conversion`<br>`/api/admin/degradation-rate`<br>`/api/admin/docs-feedback`<br>`/api/admin/error-rate`<br>`/api/admin/pool-metrics`<br>`/api/admin/rentals/accepted-recos`<br>`/api/admin/sessions` | `admin-analytics.spec.js`<br>`admin-audit.spec.js`<br>`conversion-admin.spec.js`<br>`operational-evidence-states.spec.js` | `administracao/analytics` | testado |
| admin | elemento | admin-audit | `dashboard.html#admin-audit` | `/api/admin/analytics`<br>`/api/admin/conversion`<br>`/api/admin/degradation-rate`<br>`/api/admin/docs-feedback`<br>`/api/admin/error-rate`<br>`/api/admin/pool-metrics`<br>`/api/admin/rentals/accepted-recos`<br>`/api/admin/sessions` | `admin-analytics.spec.js`<br>`admin-audit.spec.js`<br>`conversion-admin.spec.js`<br>`operational-evidence-states.spec.js` | `administracao/auditoria` | testado |
| live | painel | ▤ WORKER HASHRATE | `dashboard.html#chart-hashrate-panel` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal.spec.js` | `eventos/graficos` | testado |
| live | painel | ▤ POOL HASHRATE | `dashboard.html#chart-pool-panel` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal.spec.js` | — | testado |
| live | painel | ▤ BEST DIFFICULTY | `dashboard.html#chart-bestdiff-panel` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal.spec.js` | — | testado |
| live | painel | ▤ NETWORK DIFFICULTY | `dashboard.html#chart-net-panel` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal.spec.js` | — | falta |
| probability | painel | ⌖ BEST-SHARE / NETWORK TARGET | `dashboard.html#proximity-panel` | — | `dashboard.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js` | `modelos/best-share` | testado |
| probability | painel | ⬡ SESSION P(≥1) ESTIMATE · OBSERVED WORK | `dashboard.html#chart-cumulative-p-panel` | — | `dashboard.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js` | `modelos/probabilidade` | testado |
| probability | painel | ▦ SHARE DIFFICULTY DISTRIBUTION | `dashboard.html#chart-share-dist-panel` | — | `dashboard.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js` | `modelos/distribuicao` | testado |
| probability | painel | ◈ SESSION EVIDENCE | `dashboard.html#session-evidence-panel` | — | `dashboard.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js` | `modelos/evidencia` | testado |
| fleet | painel | ⤒ HASHRATE COMPARISON · REPORTED vs POOL | `dashboard.html#hr-compare-panel` | — | `agent-revoke.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`braiins-detector.spec.js`<br>`dashboard.spec.js`<br>`fleet-agentless-manual-add.spec.js`<br>`operational-evidence-states.spec.js` | `equipamentos/reportado-vs-pool` | testado |
| live | painel | live-mining-panel | `dashboard.html#live-mining-panel` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal.spec.js` | `eventos/live-mining` | testado |
| probability | painel | ☀ SOLO & STATS | `dashboard.html#solo-stats-panel` | `/api/market/trend`<br>`/api/snapshot` | `comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-metrics-pagination.spec.js`<br>`market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js`<br>`wallet-identity.spec.js` | `modelos/solo` | testado |
| live | painel | >> LIVE TERMINAL | `dashboard.html#terminal-panel` | `/api/push/subscribe`<br>`/api/push/vapid-key`<br>`/api/stream` | `accessibility.spec.js`<br>`comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`pause-resume-agent.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`restart-agent.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`terminal.spec.js`<br>`timezone-alert-order.spec.js` | `eventos/terminal` | falta |
| live | painel | LIVE LOG | `dashboard.html#logs-panel` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal.spec.js` | `eventos/logs` | falta |
| live | painel | * EVENT STREAM | `dashboard.html#terminal-events-panel` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-mining.spec.js`<br>`pause-resume-agent.spec.js`<br>`restart-agent.spec.js`<br>`terminal.spec.js` | `eventos/event-stream` | testado |
| — | modal | ♥ SUPPORT CYPHER65 | `dashboard.html#support-panel` | `/api/donations`<br>`/api/market/trend`<br>`/api/snapshot` | `comparison-evidence.spec.js`<br>`dashboard-kpi-cards.spec.js`<br>`dashboard-telemetry.spec.js`<br>`dashboard.spec.js`<br>`fleet-kpi-eligibility.spec.js`<br>`live-metrics-pagination.spec.js`<br>`market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`pool-detection-panel.spec.js`<br>`probability-whatif.spec.js`<br>`session-evidence-validity.spec.js`<br>`snapshot-ordering.spec.js`<br>`terminal-console.spec.js`<br>`timezone-alert-order.spec.js`<br>`upgrade-btc.spec.js`<br>`wallet-identity.spec.js`<br>`webln.spec.js` | — | falta |
| docs | painel | 📖 AXE FLEET · GUIDE | `dashboard.html#section-docs` | — | `docs-autocomplete.spec.js` | `documentacao/documentacao` | testado |
| docs | documentação | 11 · Support the Project | `dashboard.html#docs-support` | — | `docs-autocomplete.spec.js` | `suporte/suporte` | testado |
| learning | painel | 📚 LEARNING · BITCOIN ACADEMY | `dashboard.html#learning-panel` | — | — | `aprender/aprender` | testado |
| — | modal | >> CONNECT WALLET | `dashboard.html#wallet-modal` | — | `modals.spec.js`<br>`operational-evidence-states.spec.js`<br>`terminal-console.spec.js`<br>`wallet-identity.spec.js`<br>`webln.spec.js` | — | falta |
| — | modal | ⚡ CYPHER65 PRO | `dashboard.html#upgrade-modal` | `/api/ai/query`<br>`/api/axe-fleet` | `auth.spec.js`<br>`conversion-admin.spec.js`<br>`terminal-console.spec.js`<br>`upgrade-btc.spec.js` | — | falta |
| — | modal | >> TENANT LOGIN | `dashboard.html#auth-modal` | — | `auth.spec.js` | — | falta |
| — | modal | >> ALERT CENTER | `dashboard.html#alert-center-modal` | — | `alert-center-tabs.spec.js` | — | falta |
| — | modal | >> SETTINGS | `dashboard.html#settings-modal` | — | `modals.spec.js`<br>`rentals.spec.js`<br>`topbar-responsive.spec.js` | — | falta |
| — | modal | ⚡ COMPRAR HASHRATE · BRAIINS SPOT | `dashboard.html#braiins-buy-modal` | `/api/rentals/braiins/quote` | `rentals.spec.js` | — | falta |
| — | modal | RIG TRACK RECORD | `dashboard.html#rentals-rig-modal` | `/api/rentals/export`<br>`/api/rentals/rig`<br>`/api/rentals/rig/blacklist` | `rentals-accepted-restored.spec.js`<br>`rentals-accepted.spec.js`<br>`rentals-analysis-csv.spec.js`<br>`rentals-avoid.spec.js`<br>`rentals-toolbar.spec.js`<br>`rentals.spec.js` | — | falta |
| — | modal | DRILL-DOWN | `dashboard.html#rentals-drill-modal` | `/api/rentals/series/rentals` | — | — | falta |
| — | modal | 🔬 BACKTEST · E SE EU ALUGASSE… | `dashboard.html#rentals-backtest-modal` | — | — | — | falta |
| — | modal | EXPORT DATA | `dashboard.html#export-modal` | — | `dashboard.spec.js`<br>`modals.spec.js` | — | falta |
| página separada | página | Energy Advisor | `energy_advisor.html` | `/api/energy-advisor/devices`<br>`/api/energy-advisor/evaluate`<br>`/api/energy-advisor/snapshot` | `energy-advisor.spec.js`<br>`private-worker-routes.spec.js`<br>`public-static-worker.spec.js` | `equipamentos/energy-advisor` | falta |
| página separada | página | Thermal Timeline | `thermal_timeline.html` | `/api/thermal-timeline`<br>`/api/thermal-timeline/devices` | `private-worker-routes.spec.js`<br>`public-static-worker.spec.js`<br>`thermal-timeline.spec.js` | `equipamentos/thermal-timeline` | falta |
| página separada | página | Mini War Room | `mini_war_room.html` | `/api/mini-war-room` | `mini-war-room.spec.js`<br>`private-worker-routes.spec.js`<br>`public-static-worker.spec.js` | — | falta |

## Specs E2E legados

| Arquivo | Título |
| --- | --- |
| `accessibility.spec.js` | miner command confirmation is keyboard accessible and honors reduced motion |
| `admin-analytics.spec.js` | renders real admin analytics with loading settled and no page overflow |
| `admin-audit.spec.js` | ADMIN — audit trail de recomendações aceitas (Issue #96) |
| `agent-revoke.spec.js` | o gatilho sozinho não revoga: mostra a consequência antes |
| `alert-center-tabs.spec.js` | Alert Center tab strip — regression |
| `auth.spec.js` | CYPHER65 — Tenant Login (Fase 4 · B1-frontend) |
| `auto-pilot-advisory.spec.js` | Auto-Pilot advisory — automations panel |
| `auto-pilot-dryrun.spec.js` | Auto-Pilot dry-run — simulação do piloto (Issue #76) |
| `automations-arm.spec.js` | Auto-Pilot arm toggle — automations panel |
| `braiins-detector.spec.js` | Braiins OS+ Firmware Detector — E2E |
| `comparison-evidence.spec.js` | legacy comparison payloads remain unranked and uncomparable |
| `conversion-admin.spec.js` | upgrade modal opens and fires funnel event |
| `dashboard-kpi-cards.spec.js` | KPI cards — snapshot determinístico (renderKpiCards · R31) |
| `dashboard-telemetry.spec.js` | snapshot render preserves units, block semantics and topbar scope |
| `dashboard.spec.js` | CYPHER65 War Room — Dashboard E2E |
| `detect-endpoint.spec.js` | GET /api/axe-fleet/detect/<ip> — SSRF fail-closed |
| `docs-autocomplete.spec.js` | Docs autocomplete — regression |
| `energy-advisor.spec.js` | source-tagged read-only comparison, keyboard, accessible mobile layout and contained motion |
| `fleet-agentless-manual-add.spec.js` | Fleet agentless · manual add always reachable (#627) |
| `fleet-kpi-eligibility.spec.js` | reachable |
| `live-metrics-pagination.spec.js` | live metrics patch + leaderboard pagination (Issue #539) |
| `live-mining.spec.js` | LIVE MINING — Worker Intelligence |
| `market-affiliate.spec.js` | Hash Market — institutional table + affiliate (HashratePulse) |
| `mini-war-room.spec.js` | compact monitor shows only aggregate observations, zero and provenance without overflow or commands |
| `modals.spec.js` | CYPHER65 — Modals (wallet / settings / export) |
| `navigation-loading.spec.js` | AI drawer keyboard access, reduced motion and reflow |
| `operational-evidence-states.spec.js` | 14 modules have real sections and source context: |
| `operational-overview.spec.js` | Operational Overview — real data and critical states |
| `pause-resume-agent.spec.js` | FLEET COMMAND CENTER — Pause/Resume via agent |
| `pool-detection-panel.spec.js` | Pool detectada pelo ASIC — faixa do painel Pool Context |
| `private-worker-routes.spec.js` | obsolete cache eviction, private seeded offline denial and public offline control |
| `probability-whatif.spec.js` | Probability WHAT-IF difficulty slider — regression |
| `public-static-worker.spec.js` | private A/B/no-auth API/documents never survive offline; only current public static files do |
| `rentals-accepted-restored.spec.js` | RENTALS — veredito REVOGADA (Issue #84) |
| `rentals-accepted.spec.js` | RENTALS — recomendações aceitas (Issue #78) |
| `rentals-analysis-csv.spec.js` | Rentals analysis export |
| `rentals-avoid.spec.js` | RENTALS — lista avoid detalhada + BLACKLISTAR 1 clique (Issue #87) |
| `rentals-currency-units.spec.js` | rentals-currency-units.spec |
| `rentals-evidence.spec.js` | regra exige worker exclusivo e valores explícitos sem limites automáticos |
| `rentals-load-error.spec.js` | Rentals — unavailable and retry states |
| `rentals-toolbar.spec.js` | Rentals toolbar — ${viewport.name} |
| `rentals.spec.js` | RENTALS — performance dos aluguéis (P2) |
| `restart-agent.spec.js` | FLEET COMMAND CENTER — Restart via agent |
| `session-evidence-validity.spec.js` | future timestamps remain unknown; valid retained observations recover coverage |
| `snapshot-ordering.spec.js` | freshness ages while the browser is offline and polling fails |
| `terminal-console.spec.js` | pool-only operation has one summary and identified workers |
| `terminal.spec.js` | Live Terminal |
| `thermal-timeline.spec.js` | synchronized evidence lanes, real zero, PWM distinction, keyboard and accessible original layout |
| `timezone-alert-order.spec.js` | same-severity alerts preserve epoch order through DST fall-back in named zones |
| `topbar-responsive.spec.js` | header controls and source console adapt across four breakpoints |
| `upgrade-btc.spec.js` | BTC upgrade tab (P4 #249) |
| `wallet-identity.spec.js` | WALLET IDENTITY — QR + checksum + health (P0-4) |
| `webln.spec.js` | CYPHER65 — WebLN flow (mock Alby/Joule provider) |

## Rotas não atribuídas

Rotas `/api` citadas em `static/src/*.js` em blocos que não referenciam nenhum painel (ou fora dos painéis listados). Nada se perde: precisam de atribuição manual na fase 2.

| Rota | Arquivos JS | Módulo provável (pelo nome do arquivo) |
| --- | --- | --- |
| `/api/agent/token` | `49-axe-fleet.js` | fleet |
| `/api/agent/tokens/revoke` | `49-axe-fleet.js` | fleet |
| `/api/alerts` | `41-automations.js` | automations |
| `/api/alerts/acknowledge` | `41-automations.js` | automations |
| `/api/alerts/history` | `41-automations.js` | automations |
| `/api/analytics/track` | `40-app-logic.js` | — |
| `/api/auth/login` | `38-billing-auth.js` | — |
| `/api/auth/logout` | `38-billing-auth.js` | — |
| `/api/auth/refresh` | `38-billing-auth.js` | — |
| `/api/automation-executions` | `41-automations.js` | automations |
| `/api/automation-rules` | `41-automations.js` | automations |
| `/api/automation/arm` | `41-automations.js` | automations |
| `/api/automation/dry-run` | `41-automations.js` | automations |
| `/api/automation/dry-run/replay` | `41-automations.js` | automations |
| `/api/automation/status` | `41-automations.js` | automations |
| `/api/axe-fleet/detect` | `49-axe-fleet.js` | fleet |
| `/api/axe-fleet/diagnose` | `49-axe-fleet.js` | fleet |
| `/api/axe-fleet/remote/onboarding` | `49-axe-fleet.js` | fleet |
| `/api/axe-fleet/scan` | `49-axe-fleet.js` | fleet |
| `/api/axe-fleet/scan/subnets` | `49-axe-fleet.js` | fleet |
| `/api/axe-fleet/summary` | `48-fleet-cc.js` | fleet |
| `/api/chart-data` | `39b-dashboard.js` | dashboard |
| `/api/conversion/track` | `38-billing-auth.js` | — |
| `/api/devices` | `49-axe-fleet.js` | fleet |
| `/api/docs/feedback` | `40-app-logic.js` | — |
| `/api/leaderboard` | `41-automations.js` | automations |
| `/api/license-status` | `38-billing-auth.js` | — |
| `/api/network/scan` | `49-axe-fleet.js` | fleet |
| `/api/rentals.market_signals` | `46-rentals.js` | rentals |
| `/api/rentals/backtest` | `46-rentals.js` | rentals |
| `/api/rentals/braiins/bid` | `40-app-logic.js` | — |
| `/api/rentals/braiins/market` | `40-app-logic.js` | — |
| `/api/rentals/series` | `46-rentals.js` | rentals |
| `/api/set-address` | `37-wallet-support.js`<br>`40-app-logic.js` | wallet |
| `/api/settings` | `37-wallet-support.js`<br>`40-app-logic.js` | wallet |
| `/api/settings/test-auto-exclude-alert` | `40-app-logic.js` | — |
| `/api/settings/test-braiins` | `40-app-logic.js` | — |
| `/api/settings/test-mrr` | `40-app-logic.js` | — |
| `/api/settings/test-webhook` | `40-app-logic.js` | — |
| `/api/solo-mining/calc` | `39-terminal.js` | — |
| `/api/solo-mining/compare` | `39-terminal.js` | — |
| `/api/solo-mining/network` | `39-terminal.js` | — |
| `/api/support-config` | `37-wallet-support.js` | wallet |
| `/api/tailscale` | `49-axe-fleet.js` | fleet |
| `/api/tenant/status` | `48-fleet-cc.js` | fleet |
| `/api/upgrade/checkout` | `38-billing-auth.js` | — |
| `/api/upgrade/status` | `38-billing-auth.js` | — |
| `/api/upgrade/webln/confirm` | `38-billing-auth.js` | — |
| `/api/wallet/history` | `37-wallet-support.js` | wallet |

## Rotas

Auditoria de timestamps (spec §8): `a auditar` até alguém verificar se a resposta traz timestamp; sem timestamp, o v3 mostra "idade desconhecida".

| Rota | Timestamp na resposta |
| --- | --- |
| `/api/admin/analytics` | a auditar |
| `/api/admin/conversion` | a auditar |
| `/api/admin/degradation-rate` | a auditar |
| `/api/admin/docs-feedback` | a auditar |
| `/api/admin/error-rate` | a auditar |
| `/api/admin/licenses` | a auditar |
| `/api/admin/metrics` | a auditar |
| `/api/admin/pool-metrics` | a auditar |
| `/api/admin/postgres-readiness` | a auditar |
| `/api/admin/rentals/accepted-recos` | a auditar |
| `/api/admin/sessions` | a auditar |
| `/api/agent/commands/<command_id>/ack` | a auditar |
| `/api/agent/commands/pull` | a auditar |
| `/api/agent/heartbeat` | a auditar |
| `/api/agent/register` | a auditar |
| `/api/agent/telemetry` | a auditar |
| `/api/agent/token` | a auditar |
| `/api/agent/tokens/revoke` | a auditar |
| `/api/ai/query` | a auditar |
| `/api/alerts` | a auditar |
| `/api/alerts/acknowledge` | a auditar |
| `/api/alerts/history` | a auditar |
| `/api/analytics/track` | a auditar |
| `/api/audit-logs` | a auditar |
| `/api/auth/login` | a auditar |
| `/api/auth/logout` | a auditar |
| `/api/auth/refresh` | a auditar |
| `/api/auth/register` | a auditar |
| `/api/auth/status` | a auditar |
| `/api/auto-pilot/autonomous` | a auditar |
| `/api/auto-pilot/recommendations` | a auditar |
| `/api/auto-pilot/recommendations/<rec_id>/respond` | a auditar |
| `/api/auto-pilot/recommendations/audit` | a auditar |
| `/api/automation-executions` | a auditar |
| `/api/automation-rules` | a auditar |
| `/api/automation-rules/<int:rule_id>` | a auditar |
| `/api/automation/arm` | a auditar |
| `/api/automation/dry-run` | a auditar |
| `/api/automation/dry-run/replay` | a auditar |
| `/api/automation/status` | a auditar |
| `/api/axe-fleet/detect/<path:ip_or_host>` | a auditar |
| `/api/axe-fleet/devices` | a auditar |
| `/api/axe-fleet/devices/<device_id>` | a auditar |
| `/api/axe-fleet/devices/<device_id>/chart-data` | a auditar |
| `/api/axe-fleet/devices/<device_id>/config` | a auditar |
| `/api/axe-fleet/devices/<device_id>/health` | a auditar |
| `/api/axe-fleet/devices/<device_id>/history` | a auditar |
| `/api/axe-fleet/devices/<device_id>/identify` | a auditar |
| `/api/axe-fleet/devices/<device_id>/pause` | a auditar |
| `/api/axe-fleet/devices/<device_id>/refresh` | a auditar |
| `/api/axe-fleet/devices/<device_id>/restart` | a auditar |
| `/api/axe-fleet/devices/<device_id>/resume` | a auditar |
| `/api/axe-fleet/devices/<device_id>/telemetry` | a auditar |
| `/api/axe-fleet/devices/removed` | a auditar |
| `/api/axe-fleet/devices/restore` | a auditar |
| `/api/axe-fleet/diagnose/<path:ip_or_host>` | a auditar |
| `/api/axe-fleet/health` | a auditar |
| `/api/axe-fleet/miners/<device_id>/power-cycle` | a auditar |
| `/api/axe-fleet/power-cycle/status/<task_id>` | a auditar |
| `/api/axe-fleet/power-plugs` | a auditar |
| `/api/axe-fleet/power-plugs/<plug_id>/off` | a auditar |
| `/api/axe-fleet/power-plugs/<plug_id>/on` | a auditar |
| `/api/axe-fleet/power-plugs/<plug_id>/status` | a auditar |
| `/api/axe-fleet/power-plugs/<plug_id>/toggle` | a auditar |
| `/api/axe-fleet/power-plugs/save-credentials` | a auditar |
| `/api/axe-fleet/power-plugs/validate` | a auditar |
| `/api/axe-fleet/remote/devices` | a auditar |
| `/api/axe-fleet/remote/health` | a auditar |
| `/api/axe-fleet/remote/onboarding` | a auditar |
| `/api/axe-fleet/remote/status` | a auditar |
| `/api/axe-fleet/remote/test-connection` | a auditar |
| `/api/axe-fleet/scan` | a auditar |
| `/api/axe-fleet/scan/<scan_id>` | a auditar |
| `/api/axe-fleet/scan/subnets` | a auditar |
| `/api/axe-fleet/summary` | a auditar |
| `/api/axe-fleet/test-devices` | a auditar |
| `/api/best-diff-history` | a auditar |
| `/api/block-hunt` | a auditar |
| `/api/block-probability-lab/best-share` | a auditar |
| `/api/block-probability-lab/evidence-state` | a auditar |
| `/api/block-probability-lab/horizon` | a auditar |
| `/api/block-probability-lab/model-inputs` | a auditar |
| `/api/block-probability-lab/session-evidence` | a auditar |
| `/api/block-probability-lab/share-statistics` | a auditar |
| `/api/block-probability-lab/solo` | a auditar |
| `/api/block-probability-lab/target-p1-window` | a auditar |
| `/api/block-probability-lab/target-solver` | a auditar |
| `/api/block-probability-lab/what-if` | a auditar |
| `/api/chart-data` | a auditar |
| `/api/config/backup` | a auditar |
| `/api/config/restore` | a auditar |
| `/api/connect-wallet` | a auditar |
| `/api/conversion/track` | a auditar |
| `/api/devices` | a auditar |
| `/api/devices/<device_id>` | a auditar |
| `/api/devices/<device_id>/best-diff-history` | a auditar |
| `/api/devices/<device_id>/capabilities` | a auditar |
| `/api/devices/<device_id>/command` | a auditar |
| `/api/devices/<device_id>/command/confirmation` | a auditar |
| `/api/devices/<device_id>/commands` | a auditar |
| `/api/devices/<device_id>/commands/<operation_id>` | a auditar |
| `/api/devices/<device_id>/commands/<operation_id>/rollback` | a auditar |
| `/api/devices/<device_id>/commands/<operation_id>/rollback/confirmation` | a auditar |
| `/api/devices/<device_id>/diagnostics` | a auditar |
| `/api/devices/<device_id>/maintenance` | a auditar |
| `/api/devices/<device_id>/refresh` | a auditar |
| `/api/devices/<device_id>/test` | a auditar |
| `/api/devices/<device_id>/timeline` | a auditar |
| `/api/diff_events` | a auditar |
| `/api/disconnect` | a auditar |
| `/api/docs/feedback` | a auditar |
| `/api/donations` | a auditar |
| `/api/energy-advisor/devices` | a auditar |
| `/api/energy-advisor/evaluate` | a auditar |
| `/api/energy-advisor/snapshot` | a auditar |
| `/api/event_stats` | a auditar |
| `/api/export/<table>.<fmt>` | a auditar |
| `/api/fleet/summary` | a auditar |
| `/api/halving` | a auditar |
| `/api/hashrate-market` | a auditar |
| `/api/hashrate-market/history` | a auditar |
| `/api/hashrate-market/institutional` | a auditar |
| `/api/healthz` | a auditar |
| `/api/history` | a auditar |
| `/api/leaderboard` | a auditar |
| `/api/license-status` | a auditar |
| `/api/market/history` | a auditar |
| `/api/market/trend` | a auditar |
| `/api/mempool_fees` | a auditar |
| `/api/milestones` | a auditar |
| `/api/mini-war-room` | a auditar |
| `/api/monte_carlo` | a auditar |
| `/api/network/scan` | a auditar |
| `/api/network_share` | a auditar |
| `/api/opportunities` | a auditar |
| `/api/opportunities/compare` | a auditar |
| `/api/payments/btcpay/webhook` | a auditar |
| `/api/payments/webhook` | a auditar |
| `/api/pool-stats` | a auditar |
| `/api/pool/resolve` | a auditar |
| `/api/probability` | a auditar |
| `/api/probability/full` | a auditar |
| `/api/profitability` | a auditar |
| `/api/proximity` | a auditar |
| `/api/push/subscribe` | a auditar |
| `/api/push/unsubscribe` | a auditar |
| `/api/push/vapid-key` | a auditar |
| `/api/rentals` | a auditar |
| `/api/rentals/<rental_id>/evidence` | a auditar |
| `/api/rentals/<rental_id>/evidence/export` | a auditar |
| `/api/rentals/backtest` | a auditar |
| `/api/rentals/braiins/balance` | a auditar |
| `/api/rentals/braiins/bid` | a auditar |
| `/api/rentals/braiins/bid/audit` | a auditar |
| `/api/rentals/braiins/bid/reconcile` | a auditar |
| `/api/rentals/braiins/market` | a auditar |
| `/api/rentals/braiins/quote` | a auditar |
| `/api/rentals/detail` | a auditar |
| `/api/rentals/export` | a auditar |
| `/api/rentals/rig` | a auditar |
| `/api/rentals/rig/blacklist` | a auditar |
| `/api/rentals/series` | a auditar |
| `/api/rentals/series/rentals` | a auditar |
| `/api/session-snapshot` | a auditar |
| `/api/session-status` | a auditar |
| `/api/set-address` | a auditar |
| `/api/settings` | a auditar |
| `/api/settings/test-auto-exclude-alert` | a auditar |
| `/api/settings/test-braiins` | a auditar |
| `/api/settings/test-mrr` | a auditar |
| `/api/settings/test-webhook` | a auditar |
| `/api/share_timeline` | a auditar |
| `/api/snapshot` | a auditar |
| `/api/solo-mining/calc` | a auditar |
| `/api/solo-mining/compare` | a auditar |
| `/api/solo-mining/network` | a auditar |
| `/api/stream` | a auditar |
| `/api/support-config` | a auditar |
| `/api/tailscale` | a auditar |
| `/api/tax/export` | a auditar |
| `/api/tenant/status` | a auditar |
| `/api/thermal-timeline` | a auditar |
| `/api/thermal-timeline/devices` | a auditar |
| `/api/upgrade/checkout` | a auditar |
| `/api/upgrade/status/<invoice_id>` | a auditar |
| `/api/upgrade/webln/confirm` | a auditar |
| `/api/v1/status` | a auditar |
| `/api/wallet/history` | a auditar |
| `/api/workers` | a auditar |
