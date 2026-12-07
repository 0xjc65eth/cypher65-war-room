# War Room v3 — lista de paridade e auditoria de timestamps

> Gerado por `scripts/gen_v3_parity.py` — não edite à mão. Para regenerar: `python scripts/gen_v3_parity.py > docs/V3_PARITY.md`.

Uma linha por função do dashboard legado (`/`) e das páginas separadas; o status v3 de toda linha nasce como `falta` e evolui para `feito` e `testado` conforme o frontend `/v3` alcança a paridade (spec §10).

**Regra de seções de documentação:** `<section>` com a classe `doc-section` (as 13 subseções `docs-*` dentro de `#section-docs`) é documentação e não gera linha; `#section-docs` em si (módulo `docs`) gera uma linha. Toda outra `<section>` do `dashboard.html`, inclusive as aninhadas e as sem `id`, gera uma linha.

- Linhas de painel (`dashboard.html`): 49 (excluídas 13 seções de documentação)
- Páginas separadas: 3
- Specs E2E legados: 53
- Rotas `/api`: 187

## Paridade por função

| Módulo | Função | Origem | Rotas de API | Spec legado | Status v3 |
| --- | --- | --- | --- | --- | --- |
| dashboard | operation-console | `dashboard.html#operation-console` | — | `accessibility.spec.js`<br>`dashboard.spec.js`<br>`terminal-console.spec.js`<br>`topbar-responsive.spec.js` | falta |
| dashboard | Cotações | `dashboard.html (seção sem id: .console-market-strip)` | — | — | falta |
| dashboard | .console-performance | `dashboard.html (seção sem id: .console-performance)` | — | — | falta |
| dashboard | Contexto da rede Bitcoin | `dashboard.html (seção sem id: .console-market-strip)` | — | — | falta |
| dashboard, analysis | operational-overview | `dashboard.html#operational-overview` | — | `operational-overview.spec.js`<br>`terminal-console.spec.js` | falta |
| analysis, fleet | Worker fleet | `dashboard.html#section-fleet` | — | `dashboard.spec.js` | falta |
| fleet | raio-x | `dashboard.html#raio-x` | — | — | falta |
| analysis | TELEMETRIA DO WORKER | `dashboard.html#hero-worker` | — | `dashboard.spec.js`<br>`navigation-loading.spec.js`<br>`operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`terminal-console.spec.js` | falta |
| analysis | DIAGNÓSTICOS | `dashboard.html#command-center-panel` | — | — | falta |
| analysis | POOL / CONTEXTO | `dashboard.html#pool-overview` | — | `operational-overview.spec.js`<br>`terminal-console.spec.js` | falta |
| wallet | CONTA | `dashboard.html#account-panel` | — | — | falta |
| analysis | REDE BITCOIN | `dashboard.html#network-panel` | — | `operational-evidence-states.spec.js`<br>`operational-overview.spec.js`<br>`terminal-console.spec.js` | falta |
| analysis | HALVING | `dashboard.html#halving-panel` | — | — | falta |
| analysis | TAXAS / SAT/VB | `dashboard.html#fees-panel` | — | — | falta |
| analysis | CENÁRIOS / ESTIMATIVAS | `dashboard.html#profit-panel` | — | `operational-overview.spec.js` | falta |
| analysis | PARTICIPAÇÃO NA REDE | `dashboard.html#gauge-panel` | — | — | falta |
| analysis | MARCOS | `dashboard.html#milestones-panel` | — | — | falta |
| probability | MODELO DE BLOCO | `dashboard.html#block-hunt-panel` | — | `probability-whatif.spec.js` | falta |
| market | HASH MARKET · SHA-256 | `dashboard.html#market-panel` | — | `market-affiliate.spec.js`<br>`navigation-loading.spec.js`<br>`operational-overview.spec.js` | falta |
| market | COMPARAÇÃO / CENÁRIOS | `dashboard.html#decision-matrix-panel` | — | `market-affiliate.spec.js` | falta |
| rentals | ALUGUÉIS / DESEMPENHO | `dashboard.html#rentals-panel` | — | `rentals-toolbar.spec.js` | falta |
| rentals | rentals-evidence | `dashboard.html#rentals-evidence` | — | `rentals-evidence.spec.js` | falta |
| automations | ASSISTENTE / MINERAÇÃO | `dashboard.html#ai-operator-panel` | — | — | falta |
| automations | AUTOMAÇÕES / ORIENTAÇÕES | `dashboard.html#ap-advisory-panel` | — | `auto-pilot-advisory.spec.js` | falta |
| automations | AUTOMAÇÕES / SIMULAÇÃO | `dashboard.html#ap-dryrun-panel` | — | `auto-pilot-dryrun.spec.js` | falta |
| fleet | DISPOSITIVOS / SHA-256 | `dashboard.html#axe-fleet-panel` | — | `agent-revoke.spec.js`<br>`auto-pilot-advisory.spec.js`<br>`dashboard.spec.js`<br>`fleet-agentless-manual-add.spec.js`<br>`navigation-loading.spec.js`<br>`operational-overview.spec.js` | falta |
| alerts | EVENTOS / SHARES | `dashboard.html#events-panel` | — | — | falta |
| analysis | POOL / RANKING | `dashboard.html#leaderboard-panel` | — | — | falta |
| live | SHARES / ATIVIDADE | `dashboard.html#timeline-panel` | — | — | falta |
| fleet | AGENTE LOCAL / TAILSCALE | `dashboard.html#remote-panel` | — | — | falta |
| alerts | ALERTAS / OPERAÇÃO | `dashboard.html#alerts-panel` | — | — | falta |
| admin | ADMINISTRAÇÃO | `dashboard.html#admin-panel` | `/api/admin/analytics`<br>`/api/admin/degradation-rate`<br>`/api/admin/docs-feedback`<br>`/api/admin/error-rate`<br>`/api/admin/pool-metrics`<br>`/api/admin/rentals/accepted-recos`<br>`/api/admin/sessions` | `admin-audit.spec.js`<br>`conversion-admin.spec.js` | falta |
| admin | admin-analytics | `dashboard.html#admin-analytics` | — | `admin-analytics.spec.js` | falta |
| live | ▤ WORKER HASHRATE | `dashboard.html#chart-hashrate-panel` | — | — | falta |
| live | ▤ POOL HASHRATE | `dashboard.html#chart-pool-panel` | — | — | falta |
| live | ▤ BEST DIFFICULTY | `dashboard.html#chart-bestdiff-panel` | — | — | falta |
| live | ▤ NETWORK DIFFICULTY | `dashboard.html#chart-net-panel` | — | — | falta |
| probability | ⌖ BEST-SHARE / NETWORK TARGET | `dashboard.html#proximity-panel` | — | — | falta |
| probability | ⬡ SESSION P(≥1) ESTIMATE · OBSERVED WORK | `dashboard.html#chart-cumulative-p-panel` | — | — | falta |
| probability | ▦ SHARE DIFFICULTY DISTRIBUTION | `dashboard.html#chart-share-dist-panel` | — | — | falta |
| probability | ◈ SESSION EVIDENCE | `dashboard.html#session-evidence-panel` | — | — | falta |
| fleet | ⤒ HASHRATE COMPARISON · REPORTED vs POOL | `dashboard.html#hr-compare-panel` | — | — | falta |
| live | live-mining-panel | `dashboard.html#live-mining-panel` | — | — | falta |
| probability | ☀ SOLO & STATS | `dashboard.html#solo-stats-panel` | — | — | falta |
| live | >> LIVE TERMINAL | `dashboard.html#terminal-panel` | — | — | falta |
| live | LIVE LOG | `dashboard.html#logs-panel` | — | — | falta |
| live | * EVENT STREAM | `dashboard.html#terminal-events-panel` | — | — | falta |
| docs | 📖 AXE FLEET · GUIDE | `dashboard.html#section-docs` | — | `docs-autocomplete.spec.js` | falta |
| learning | 📚 LEARNING · BITCOIN ACADEMY | `dashboard.html#learning-panel` | — | — | falta |
| página separada | Energy Advisor | `energy_advisor.html` | `/api/energy-advisor/devices`<br>`/api/energy-advisor/evaluate`<br>`/api/energy-advisor/snapshot` | `energy-advisor.spec.js`<br>`private-worker-routes.spec.js`<br>`public-static-worker.spec.js` | falta |
| página separada | Thermal Timeline | `thermal_timeline.html` | `/api/thermal-timeline`<br>`/api/thermal-timeline/devices` | `private-worker-routes.spec.js`<br>`public-static-worker.spec.js`<br>`thermal-timeline.spec.js` | falta |
| página separada | Mini War Room | `mini_war_room.html` | `/api/mini-war-room` | `mini-war-room.spec.js`<br>`private-worker-routes.spec.js`<br>`public-static-worker.spec.js` | falta |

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
| `/api/upgrade/checkout` | a auditar |
| `/api/upgrade/status/<invoice_id>` | a auditar |
| `/api/upgrade/webln/confirm` | a auditar |
| `/api/v1/status` | a auditar |
| `/api/wallet/history` | a auditar |
| `/api/workers` | a auditar |
