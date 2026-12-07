# War Room v3 — novo frontend em React

**Data**: 2026-12-07 · **Status**: rascunho para aprovação · **Protótipo visual**: https://claude.ai/artifact/5iGDGvdkpegVCu9ZXKBT4Y (versão "Pulso", será refeito com a estrutura completa de abas)

## 1. Intenção e porquê

O dono do produto quer um War Room **profissional e completo** (abas, seções, toda a informação que existe hoje), com cara **futurista e inovadora**, mas que **não pareça feito por IA**. Toda funcionalidade atual precisa aparecer e continuar operante.

O público vai do minerador caseiro à fazenda industrial e ao investidor. A primeira entrega atende **minerador caseiro e pequenas fazendas** (até ~200 máquinas), que é a base atual e o que o backend já suporta (AxeOS, cgminer, Braiins OS). A estrutura nasce preparada para indústria e investidor, que entram em fases posteriores.

## 2. Objetivos, não-objetivos, anti-objetivos

**Objetivos**
- Reescrever o frontend web em React com **paridade total** de funções com o `dashboard.html` atual, mais Energy Advisor, Thermal Timeline e Mini War Room.
- Informação organizada em grupos → módulos → seções (abas), com barra de comando ⌘K como atalho.
- Telemetria honesta visível: cada número mostra a idade do dado; dado velho fica marcado, nunca estimado.
- Estrutura de **densidade** (casa / fazenda) e **papel** (operador / técnico / investidor) desde o início, mesmo que só casa/pequena fazenda e operador sejam completos na fase 1.

**Não-objetivos (fase 1)**
- Escala industrial (milhares de máquinas, multi-site, mapa físico de racks, SSO).
- Mudanças de backend além do mínimo para servir o v3 e expor timestamps que faltam.
- Substituir o app mobile.

**Anti-objetivos (seria fracasso mesmo funcionando)**
- Qualquer operação que hoje funciona ficar sem tela, ou mudar de comportamento (comando real, pagamento, automação).
- Visual com "cara de IA": degradês, brilho neon, vidro fosco, emoji, cartões com faixa colorida lateral, títulos gigantes ocupando a tela.
- Número inventado, interpolado ou "projetado" para preencher lacuna de dado.
- Promessa de lucro, prazo de bloco ou ROI.

## 3. Restrições

- `CLAUDE.md`: nunca comando real de dispositivo, pagamento real ou API de produção em teste; telemetria honesta; sem linguagem de lucro garantido; nunca push/merge para master sem ordem humana.
- O backend Flask (76 rotas `/api`) é a fonte da verdade e não muda de contrato; o v3 é cliente dele.
- CSP: a branch `claude/red-csp-nonce` adiciona nonce por requisição. O bundle do v3 não pode depender de script inline nem de `eval`.
- O painel atual continua sendo o padrão em `/` até a paridade estar completa.
- Coerência com o app mobile (React 19 + TypeScript): mesmas versões principais, tipos compartilháveis.

## 4. Abordagens consideradas

| | Abordagem | Troca | Decisão |
|---|---|---|---|
| A | Nova pele no HTML atual (só CSS e moldura) | Rápida e segura, mas mantém a pilha de ~50 painéis | Descartada: não entrega o "inovador" |
| B | Nova casca em cima do HTML atual, migrando módulo a módulo e preservando os 810 seletores do JS | Menor risco, mas fica preso ao JS legado | Recomendada pelo Claude, **não escolhida** |
| C | Novo frontend em React consumindo as mesmas APIs | Liberdade total de estrutura e visual; custo de meses e risco de perder função no caminho | **Escolhida pelo dono do produto** |

O risco de C é mitigado por: v3 convivendo em `/v3`, lista de paridade função a função, e E2E próprio do v3.

## 5. Decisões já tomadas

- **Stack**: Vite + React 19 + TypeScript, em `web/`. Sem Next.js (não há servidor Node). Build estático servido pelo Flask em `/v3`.
- **Convivência**: `/` segue com o painel atual. A troca do padrão só acontece com a lista de paridade 100% marcada e aprovação humana.
- **Público da fase 1**: casa e pequenas fazendas, papel operador. Visão investidor (só leitura) entra na fase 4.
- **Branch de partida** *(decisão do Claude)*: `claude/v2-upgrade`. O v3 é construído já compatível com a CSP com nonce da `claude/red-csp-nonce` (sem script inline, sem `eval`), para não depender de quando ela for mesclada.
- **Tipos** *(decisão do Claude)*: copiados de `mobile/src/types` e `mobile/src/api/client.ts` para `web/src/api/`, sem pacote compartilhado. Um workspace comum mexeria no CI do mobile; pode ser feito depois.
- **Linguagem visual**: instrumento de verdade (sala de controle de tráfego aéreo, aviônica, telemetria de F1, terminal financeiro). Densidade alinhada em grade, números monoespaçados com unidade, linhas finas em vez de cartões, estado escrito em texto além da cor, idade em cada dado. Identidade mantida: fundo quase preto, laranja Bitcoin `#f7931a`, verde/âmbar/vermelho já definidos em `static/style.css`.

## 6. Arquitetura de informação

Barra superior fixa: marca, seletor de papel/densidade, ⌘K, estado da fonte de dados (ao vivo / atrasado com idade), alertas abertos.

Faixa de status compacta (substitui o "veredito gigante" do protótipo): veredito em uma linha, hashrate, máquinas ativas, temperatura máxima, última share, cada um com idade.

| Grupo | Módulo | Seções (abas internas) — origem no `dashboard.html` atual |
|---|---|---|
| Operação | Painel | Console da operação, Estado da operação / evidência, Cotações |
| | Carteira | Conta, Identidade da wallet (QR, checksum, saúde), Upgrade BTC / pagamentos |
| | Equipamentos | Frota (workers), Raio-X, Dispositivos SHA-256, Agente local / Tailscale, Hashrate reportado vs pool, Energy Advisor, Thermal Timeline |
| | Eventos | Live Mining, Gráficos (worker, pool, best diff, network diff), Atividade de shares, Terminal, Logs, Event stream |
| Análise e mercado | Análise | Worker principal, Diagnósticos, Pool, Rede Bitcoin, Halving, Taxas, Cenários, Participação na rede, Marcos, Ranking |
| | Modelos | Modelo de bloco, Best-share vs alvo, P(≥1) da sessão, Distribuição de dificuldade, Evidência da sessão, Solo & stats |
| | Hash Market | Mercado SHA-256, Matriz de decisão |
| | Aluguéis | Desempenho, Evidência do pool de destino |
| Gestão | Alertas | Alertas, Eventos / shares |
| | Automações | Assistente, Orientações, Simulação (dry-run) |
| | Administração | Administração, Analytics, Auditoria |
| Referência | Documentação, Aprender, Suporte | Conteúdo atual |

Mini War Room: vira uma rota própria do v3 (`/v3/mini`), mesma linguagem visual.

## 7. Densidade e papéis

- **Densidade casa** (padrão até 20 máquinas): frota em blocos por máquina, Modelos visível no menu principal.
- **Densidade fazenda** (padrão acima de 20): frota em tabela densa, ordenável, filtrável e virtualizada; ações em lote com confirmação.
- **Papel operador**: tudo.
- **Papel investidor**: só leitura; esconde todo controle que age em máquina, carteira ou automação; destaca uptime, hashrate, custo de energia já calculado pelo Energy Advisor e as exportações CSV/JSON que já existem (`routes/export_routes.py`). **PDF e "receita observada" ficam fora** desta reescrita: são funcionalidades novas de backend, e receita em mineração solo encosta no anti-objetivo de promessa de lucro. *(decisão do Claude)*
- **Papel técnico**: fase posterior.

**Mapeamento para o backend** *(decisão do Claude)*: o backend já tem `viewer < member < admin` (`services/tenant.py`). Investidor = `viewer`, operador = `member`/`admin`, administração só para `admin`. O papel vem da sessão autenticada, nunca de um seletor livre. Em instalação self-host sem autenticação configurada, o servidor libera tudo; nesse caso a visão investidor é só uma preferência de exibição e a tela diz isso explicitamente. Esconder um botão nunca substitui checagem no servidor.

## 8. Dados e telemetria honesta

- Cliente de API tipado em `web/src/api/`, com tipos baseados no `mobile/src/api/client.ts`.
- Todo valor exibido carrega `{valor, unidade, observado_em, fonte}`. A UI calcula a idade e aplica três estados: ao vivo, atrasado (marcado com a idade), sem dado ("—" com motivo). Nunca preenche lacuna.
- Onde a API não devolve timestamp, o v3 mostra o valor com o rótulo **"idade desconhecida"**, nunca uma idade inferida. A correção definitiva é no backend (campo novo, sem quebrar contrato), registrada numa auditoria de timestamps feita na fase 1; ela não bloqueia a paridade. *(decisão do Claude)*
- Atualização por polling com a mesma cadência do painel atual; tempo real (SSE/WebSocket) fica para a fase industrial.

## 9. Operações que agem no mundo

Comandos de dispositivo, automações, aluguéis, pagamentos e carteira seguem exatamente os fluxos atuais: mesmas rotas, mesmas confirmações (inclusive confirmação digitada do Auto-Pilot), mesmo dry-run. Nenhuma operação nova é criada na fase 1. Cada uma entra na lista de paridade com seu teste E2E.

## 10. Lista de paridade

Arquivo `docs/V3_PARITY.md`, uma linha por função do painel atual: módulo, função, rota(s) de API, spec E2E legado que a cobre, status no v3 (falta / feito / testado). A lista é gerada primeiro, a partir do `dashboard.html`, `templates/energy_advisor.html`, `templates/thermal_timeline.html`, `templates/mini_war_room.html`, `static/src/*.js` e dos 53 specs em `tests/e2e/`, antes de qualquer tela.

**Definição de "feito"** *(decisão do Claude)*: uma linha só fica "testado" quando tem spec E2E do v3 cobrindo-a, inclusive as funções que hoje não têm spec legado. Quando o v3 virar o padrão, os templates separados (Energy Advisor, Thermal Timeline, Mini War Room) são aposentados junto com o `dashboard.html`, por decisão humana.

## 11. Testes

- Unidade: Vitest + Testing Library para componentes e cliente de API.
- E2E: novos specs Playwright em `tests/e2e-v3/`, rodando contra o mesmo servidor sem poller usado nos E2E atuais (sem API de produção).
- O CI atual segue intacto; o v3 ganha seu próprio job.
- Acessibilidade: axe em cada módulo, navegação completa por teclado, contraste 4.5:1.

## 12. Fases

1. **Fundação**: `web/` com Vite, rota `/v3` no Flask, casca (barra, faixa de status, grupos, abas, ⌘K), cliente de API, sistema visual, lista de paridade gerada.
2. **Operação diária**: Painel, Equipamentos (inclui Energy Advisor e Thermal Timeline), Eventos, Alertas.
3. **Análise e mercado**: Análise, Modelos, Hash Market, Aluguéis.
4. **Gestão e conta**: Carteira, Automações, Administração, visão investidor.
5. **Referência e troca**: Documentação, Aprender, Suporte, Mini War Room; paridade 100%; decisão humana de tornar `/v3` o padrão.

Estimativa honesta: **meses**, não semanas. Cada fase termina com E2E verde e revisão humana.

## 13. Deixado para quem for construir

- Biblioteca de gráficos (o painel atual usa Chart.js com SRI; pode continuar ou trocar por algo mais leve).
- Gerenciamento de estado (React Query para dados remotos é a sugestão; sem Redux salvo necessidade).
- Detalhe de cada componente visual, dentro da linguagem da seção 5.
- Como o Flask serve `/v3` (rota estática com o nonce/CSP corretos).
