# ⚡ CYPHER65 War Room · Deploy & Operations

Guia de implantação **adaptado à realidade do projeto** (a stack enxuta que
realmente roda: Flask + SQLite + Tailscale opcional). Sem Kafka, ClickHouse,
InfluxDB obrigatório ou TimescaleDB — o sistema é self-contained e sobe com
um único comando.

> ⚠️ **Nota de honestidade**: um rascunho anterior propunha uma stack
> "cypher65-ultimate" com Kafka/ClickHouse/InfluxDB/TimescaleDB. Essa
> arquitetura referenciava módulos que não existem neste repositório
> (`run.py`, `core/axe_registry.py`, `routes/fleet.py`, `workers/`) e se
> contradizia ("sem libs externas" vs `influxdb_client`/`aiokafka`). Esta
> versão entrega o **mesmo valor operacional com a arquitetura real**:
> SQLite como fonte da verdade + mirror InfluxDB **opcional** + acesso
> remoto via Tailscale.

---

## 🚀 Instalação (1 comando)

No servidor Linux/Ubuntu **na mesma rede dos mineradores**:

```bash
curl -sSL https://raw.githubusercontent.com/0xjc65eth/cypher65-war-room/master/install.sh | bash
```

O script pergunta apenas 3 coisas:
1. **Tailscale Auth Key** (opcional — vazio = só local; cria em
   https://login.tailscale.com/admin/settings/keys)
2. **Sub-rede local** dos mineradores (ex: `192.168.1.0/24`)
3. **Rate limit** (default `300`)

Ele gera o `.env`, faz o build e sobe o stack. Ao final mostra a URL do
dashboard e, se você deu a chave Tailscale, a URL remota
`https://cypher65-<hostname>.ts.net`.

### Manual (equivalente)

```bash
cp .env.example .env      # edite BTC_ADDRESS + WORKER_NAME
docker compose up -d --build                 # só local
docker compose --profile tailscale up -d     # com acesso remoto
```

---

## 🏗 Componentes

| Arquivo | Função |
|---|---|
| `Dockerfile` | Imagem slim do app real (`python app.py`, porta **8765**, healthcheck `/api/healthz`) |
| `docker-compose.yml` | App + **sidecar Tailscale opcional** (profile `tailscale`, subnet router, `tailscale serve` em 443) |
| `install.sh` | Instalador interativo 1-comando (idempotente, preserva `.env`) |
| `core/data_layer.py` | Camada de dados **SQLite-first** + mirror InfluxDB **opcional** com circuit breaker e cache quente |
| `core/alerts/automation_engine.py` | Motor de automação com **deadlock prevention** (conflitos resolvidos por prioridade) |

### Por que sem InfluxDB/ClickHouse/Kafka?

- **SQLite (WAL)** já persiste tudo com zero infra — perfeito para 1 servidor
  e dezenas de miners.
- **InfluxDB é opcional** e ativado só se `INFLUXDB_URL` estiver definido **e**
  o pacote `influxdb_client` estiver instalado. Falha do mirror **nunca** derruba
  o app (circuit breaker abre após 3 falhas/60s e re-tenta em 5min).
- **ClickHouse/Kafka** são justificáveis a partir de ~1.000 miners; para a
  escala atual adicionam latência de deploy e superfície de falha sem ganho.

---

## ⚙ Multi-processo (gunicorn + workers) — opcional

O default é **single-process**: `python app.py` serve HTTP **e** roda os
workers de background (poll loop, hash-market warmup, donation watcher,
auto-backup) no mesmo processo. Isso funciona perfeitamente para
self-host/Tailscale/Render free tier.

Para uma topologia **multi-processo** (escala ou deploy em container com
`gunicorn`), o projeto agora oferece um entrypoint separado de workers:

```bash
# Processo 1 — HTTP (gunicorn):
gunicorn -k gevent -w 2 -b 0.0.0.0:8765 app:app

# Processo 2 — telemetria/workers (em outro container ou no mesmo host):
python -m services.workers
```

**Limitação honesta (SSE):** `/api/stream` (live-push) fan-out é
in-process. Na topologia de dois processos, o live-push só chega a quem
está conectado ao processo HTTP dono da conexão; o dashboard cobre com o
poll de 15s (cache) — suficiente para telemetria. Para live-push total
multi-worker seria preciso um pub/sub compartilhado (Redis) — não
implementado. Prefira `python app.py` quando live-push importar.

`render.yaml` documenta o mesmo: **nunca** rode `gunicorn app:app` sozinho
sem o processo de workers — o dashboard ficaria vazio para sempre.

**Limitação honesta (rate limiting):** o rate limiter usa um dict in-memory
por processo. Com N workers gunicorn, cada worker tem seu próprio contador —
o limite efetivo por IP/tenant é N × `RATE_LIMIT_PER_MINUTE`. Para o
endpoint de auth (`AUTH_RATE_LIMIT_PER_MINUTE=10`), isso sobe para 10×N.
No single-process (`python app.py`) o limite é exato. Um limiter
distribuído (Redis) seria necessário para enforcement preciso em
multi-worker; não implementado.

## 📈 Saúde e métricas (V2)

### `/api/healthz`: veredito de frescor
Sempre responde **HTTP 200** e `ok: true`. Uma API de provedor fora do ar não pode
fazer o health check do Render reiniciar o processo em loop. O frescor é *reportado*:

| Campo | Significado |
|-------|-------------|
| `status` | `ok`, `stale` (último poll mais velho que `stale_after_s`) ou `no_data` (nenhum poll concluído ainda) |
| `stale` | `true` só quando há dado **e** ele passou do limite |
| `stale_after_s` | `3 × POLL_INTERVAL` (padrão 45 s) |
| `age_s` | segundos desde o último poll; **`null`** em `no_data` (nunca um número inventado) |

Para alertar sobre dado parado, use `status == "stale"`, não o código HTTP.

### `/api/admin/metrics`: Prometheus (texto 0.0.4)
Protegido pelo mesmo gate do `/api/admin/*`: localhost sem proxy, ou header
`X-API-Key` igual à `API_KEY` do operador. Atrás de proxy (Render), a chave é obrigatória.

```yaml
scrape_configs:
  - job_name: cypher65
    metrics_path: /api/admin/metrics
    scheme: https
    static_configs: [{ targets: ["<seu-host>"] }]
    # Header customizado: use `http_headers` se a sua versão do Prometheus suportar
    # (confira a documentação dela); senão, um proxy reverso que injete X-API-Key.
    http_headers:
      X-API-Key: { files: ["/etc/prometheus/cypher65_api_key"] }
```

Séries: `cypher65_snapshot_age_seconds`, `cypher65_snapshot_stale`,
`cypher65_snapshot_stale_after_seconds`, `cypher65_errors_24h`,
`cypher65_degradations_24h`, `cypher65_degradations_since_boot_total`,
`cypher65_sli_value{sli=…}`, `cypher65_sli_target{sli=…}`.

**Telemetria honesta:** um valor desconhecido é **omitido** (a série some), nunca exportado como 0.
Antes do primeiro poll, `cypher65_snapshot_age_seconds` não aparece. Use `absent()` para
"sem dado" e o valor para "dado medido", por exemplo:

```promql
absent(cypher65_snapshot_age_seconds)            # nenhum poll concluído
cypher65_snapshot_stale == 1                     # dado parado
```

## 💾 Persistência no Render — backup remoto criptografado via GitHub gist

> **Decisão CFO/CRO (2026-08-09):** o projeto roda no **free tier ($0)** e a
> persistência é feita com **backup remoto automático criptografado** em um **gist não listado
> do GitHub** (`services/remote_backup.py`). O free tier do Render apaga o
> SQLite a cada redeploy/restart — este mecanismo restaura os dados no boot
> seguinte, então **credenciais, settings, alertas e histórico por-usuário
> (multi-tenant) sobrevivem a deploys sem pagar nada.**

### Como funciona

- A cada `REMOTE_BACKUP_INTERVAL` (default 600s), o app faz um snapshot
  crash-safe do SQLite (`sqlite3.Connection.backup`), cifra-o com Fernet e
  envia somente ciphertext autenticado a um **gist não listado**.
- No boot, se o DB local está vazio (boot efêmero) e o gist tem snapshot,
  o app **restaura** o arquivo antes de qualquer escrita. Um DB que já tem
  dados de usuário **nunca é sobrescrito**.
- É env-gated: sem `GITHUB_TOKEN` **ou** `REMOTE_BACKUP_ENCRYPTION_KEY`, nada
  acontece. Backups legados em base64/plaintext são rejeitados no restore.

### Ativação (uma vez, $0)

> O blueprint (`render.yaml`) provisiona as três
> vars — `GITHUB_TOKEN` com `sync: false` (a chave é criada no deploy, o
> **valor nunca vai para o git** — só no dashboard),
> `REMOTE_BACKUP_ENCRYPTION_KEY` com `sync: false` e
> `REMOTE_BACKUP_INTERVAL=300`. O operador deve preencher os dois secrets.

1. Crie um **Personal Access Token** do GitHub com scope `gist`:
   GitHub → Settings → Developer settings → Personal access tokens →
   **Generate new token (classic)** → marque `gist` → copie.
   (PAT fine-grained também funciona se tiver permissão de escrita em gists;
   o classic com scope `gist` é o caminho mais simples e suficiente.)
2. Gere uma chave dedicada e guarde-a em seu cofre de secrets:
   ```bash
   python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
   ```
3. Render → Dashboard → o serviço → **Environment** → edite a var
   `GITHUB_TOKEN` (criada pelo blueprint com `sync: false`) e cole o token
   como secret. Cole a chave gerada em `REMOTE_BACKUP_ENCRYPTION_KEY`.
   `REMOTE_BACKUP_INTERVAL` já vem com `300`.
4. **Redeploy** (ou Restart). Confira no log:
   `[remote_backup] snapshot pushed ... -> gist ...`
5. **Valide no shell do Render** (Render → o serviço → Shell):
   ```bash
   python scripts/verify_remote_backup.py             # probe read-only
   python scripts/verify_remote_backup.py --roundtrip # + teste de upload
   ```
   Saída esperada: `✔ verified — the gist is receiving backups...` (exit 0).
   O `--roundtrip` grava em um arquivo de verificação **separado**
   (`war_room.verify.sqlite.enc`) — nunca toca no snapshot real.
6. Teste o restore em staging: grave um marcador não sensível → faça backup →
   recrie a instância efêmera → confirme o marcador e `PRAGMA quick_check`.
   Não valide produção apagando dados.

> 🔒 Gists secretos são não listados, mas qualquer pessoa com a URL pode
> acessá-los. A confidencialidade vem da chave Fernet dedicada, nunca enviada
> ao GitHub.

### Limites honestos

- **Única instância**: o backup pressupõe 1 serviço web. Com 2+ instâncias
  o restore poderia pisar em dados frescos — não rode replicação neste modo.
- **Tamanho**: limite de arquivo do gist (~100MB) — folga enorme para o
  SQLite real deste app (poucos MB). Se um dia exceder, aí sim migrar para
  Postgres (Supabase/Neon free tier — Gravity Index recommend). A migração é
  gated por tração e ensaio com backup real; veja
  [`POSTGRES_MIGRATION.md`](POSTGRES_MIGRATION.md).

### ⚠️ Rotação de chaves

As credenciais (`braiins_api_key`, `mrr_api_key`, `mrr_api_secret`) são
armazenadas **criptografadas com Fernet derivado do `SECRET_KEY`**. Isso
significa:

- **Trocar o `SECRET_KEY` torna credenciais legadas ilegíveis.** O app falha
  fechado; cada tenant deve salvar novamente as credenciais.
- **Sem `SECRET_KEY`** (open self-host), os valores ficam em plaintext
  (comportamento legado, sem mudança).
- **Trocar/perder `REMOTE_BACKUP_ENCRYPTION_KEY` torna snapshots anteriores
  irrecuperáveis.** Preserve a chave até concluir e testar uma rotação explícita.

---

## ₿ Canal Bitcoin em produção — BTCPay Server

> **Estado atual (27-Aug-2026): NÃO operacional.** O deploy público reporta
> `btcpay: false` e `webln: false`. As instruções desta seção são um runbook de
> ativação futura; não indicam que pagamentos estejam disponíveis. Até todos os
> critérios de smoke test e pagamento de prova serem satisfeitos, a aplicação
> mantém o checkout oculto e oferece beta/trial ou chave administrativa.

> **Cartão/Lemon Squeezy:** o adaptador legado não deve ser ativado. Webhooks
> assinados e deduplicados continuam aceitos para pedidos históricos, porém
> ainda não há entrega autenticada da chave CYPHER65 ao browser comprador.
> Mesmo com todas as `LEMON_SQUEEZY_*`, `/api/license-status` mantém
> `payments: null` e o checkout por cartão retorna 503.

### Decisão

Use **BTCPay Server** em produção. O War Room precisa criar uma invoice única,
consultar seu estado e receber `InvoiceSettled` assinado antes de emitir a
licença. BTCPay entrega on-chain e Lightning pela mesma store e mantém a
custódia com o operador. O `LN_INVOICE_ENDPOINT` permanece somente como
adapter legado interno e não habilita checkout comercial durante o beta.

A API oficial recomenda chave restrita aos endpoints usados. Para este app,
limite a chave à store correta com **Create invoice**
(`btcpay.store.cancreateinvoice`) e **View invoices**
(`btcpay.store.canviewinvoices`). O webhook pode ser criado manualmente no
painel; não dê permissão de alterar webhooks à chave de runtime. Referências:
[Greenfield API](https://docs.btcpayserver.org/API/Greenfield/v1/) e
[guia oficial de integração](https://docs.btcpayserver.org/Development/ecommerce-integration-guide/).

### 1. Preparar a store BTCPay

1. Configure na store a wallet on-chain e/ou o node Lightning que realmente
   receberá os pagamentos. `PAYMENT_BTC_ADDRESS` no War Room é referência do
   operador; ele **não substitui** a wallet da store nem liquida invoices
   BTCPay, que usam endereços próprios.
2. Copie o Store ID.
3. Em `Account → Manage account → API keys`, crie uma chave vinculada somente
   a essa store e somente com Create invoice + View invoices.
4. Em `Store settings → Webhooks`, crie um webhook habilitado:
   - payload: `https://cypher65-war-room.onrender.com/api/payments/btcpay/webhook`;
   - evento específico: `InvoiceSettled`;
   - automatic redelivery: ligado;
   - copie o secret gerado. O BTCPay assina o corpo bruto no header
     `BTCPay-Sig` como HMAC-SHA256; o app rejeita assinatura ausente/inválida.

### 2. Configurar secrets no Render

O `render.yaml` provisiona os nomes abaixo com `sync: false`. Cole valores
reais somente em `Render → cypher65-war-room → Environment`; nunca em Git,
Issue, PR, log ou terminal compartilhado.

| Variável | Obrigatória | Valor esperado |
|---|---:|---|
| `BTCPAY_URL` | sim | origem HTTPS da instância, sem `/api/v1` |
| `BTCPAY_API_KEY` | sim | chave Greenfield store-scoped |
| `BTCPAY_STORE_ID` | sim | id exato da store |
| `BTCPAY_WEBHOOK_SECRET` | sim | secret do webhook acima |
| `BTCPAY_RECONCILIATION_VERIFIED` | sim, após validar | `0` durante configuração; `1` somente após concluir a seção 4 |
| `PAYMENT_BTC_ADDRESS` | política operacional | endereço de receita/referência, diferente da wallet monitorada em `BTC_ADDRESS` |

Deixe `BTCPAY_RECONCILIATION_VERIFIED=0` e `LN_INVOICE_ENDPOINT` vazio durante
todo o ensaio. Credenciais completas com o gate em `0` devem continuar
reportando `btcpay: false`, `checkout_state: unavailable` e
`checkout_unavailable_reason: reconciliation_required`.

O contrato legado de `LN_INVOICE_ENDPOINT` continua documentado apenas para
compatibilidade interna:

```text
GET <LN_INVOICE_ENDPOINT>?amount_sat=N&memo=CYPHER65+PRO
→ {"invoice":"lnbc…", "payment_hash":"<hex>"}
```

Nem `LN_ADDRESS` nem `LN_INVOICE_ENDPOINT` habilitam checkout público no beta.

### 3. Redeploy e smoke test sem inventar sucesso

Após salvar as variáveis, faça redeploy e execute exatamente contra produção:

```bash
BASE_URL=https://cypher65-war-room.onrender.com

curl -fsS "$BASE_URL/api/healthz"
curl -fsS "$BASE_URL/api/license-status"
curl -fsS -X POST "$BASE_URL/api/upgrade/checkout" \
  -H 'Content-Type: application/json' \
  --data '{"plan":"pro","method":"btc"}'
```

Critérios:

- `/api/license-status` só pode mudar `checkout_state` para `available` quando
  URL, API key, Store ID, webhook secret e o gate de reconciliação estiverem
  configurados;
- antes disso, deve responder `payment_state: "checkout_unavailable"` e a UI
  não pode renderizar CTA de compra;

- health retorna HTTP 200;
- `license-status` retorna `"btcpay": true`;
- checkout retorna HTTP 200 com `provider=btcpay`, `invoice_id` não vazio,
  `status_token` não vazio (necessário no poll; manter apenas em memória),
  `checkout_url` HTTPS e `amount_sat > 0`;
- a invoice aparece na store correta. Criar invoice não prova liquidação e
  não autoriza marcar o canal como concluído.

### 4. Prova de settlement e licença

Para executar o ensaio, habilite `BTCPAY_RECONCILIATION_VERIFIED=1` somente
em ambiente de teste isolado. Então:

1. Abra o `checkout_url` gerado e pague uma invoice de teste real (Lightning
   reduz tempo/custo do teste).
2. No BTCPay, confirme delivery HTTP 200 do evento `InvoiceSettled` para o
   webhook do War Room. `Processing`, `Expired` e `Invalid` são no-op.
3. Consulte `GET /api/upgrade/status/<invoice_id>` com o header
   `X-Checkout-Token: <status_token>` até obter `status=Settled` e uma
   `license_key` não vazia. Não use query string, storage persistente ou logs.
4. Reenvie a delivery no painel BTCPay: deve retornar a mesma chave; a tabela
   `processed_invoices` usa `invoice_id` como dedupe e não emite uma segunda.
5. Ative a chave no modal e confirme `tier=pro` em `/api/license-status` no
   navegador/sessão que enviou `X-License-Key`.

Somente após todos os cinco passos, sem divergência entre BTCPay, webhook,
ledger local e licença, replique o gate `BTCPAY_RECONCILIATION_VERIFIED=1` no
ambiente alvo. Se qualquer passo falhar, volte o ambiente de teste para `0` e
mantenha produção em `0`.

Registre no issue apenas timestamp, status HTTP, invoice id mascarado e
resultado de idempotência. Nunca cole API key, secret, invoice completa,
preimage ou licença.

### 5. Falha segura e rollback

- Se qualquer credencial BTCPay faltar ou o gate de reconciliação não for `1`,
  a aba fica oculta e o checkout responde 503. Isso evita receber sem conseguir
  cumprir.
- Resposta 502 indica falha na criação da invoice: valide URL, store, scopes e
  conectividade antes de reativar o canal.
- Assinatura inválida retorna 403 e nunca emite licença.
- Para rollback imediato, defina `BTCPAY_RECONCILIATION_VERIFIED=0` e faça
  redeploy; confirme `"btcpay": false`. Depois remova as credenciais se o canal
  não será retomado. Não deixe configuração parcial exposta.
- Não apague `processed_invoices` ou `btcpay_invoice_plans`: são o ledger de
  idempotência e o vínculo invoice → plano.

#### 5.1 Recuperação de fulfillment (Issue #565)

A emissão da licença é **uma única transação SQLite** (`BEGIN IMMEDIATE`):
claim em `processed_invoices` + INSERT em `pro_licenses` + vínculo da chave
commitam juntos. Um crash no meio do fulfillment **desfaz tudo** — a redelivery
do webhook (BTCPay) ou o reenvio do preimage (WebLN) cumpre o pedido do zero,
sem intervenção manual. Não existem mais estados intermediários persistentes
desse fluxo.

**Claim órfão (legado, pré-#565):** uma linha em `processed_invoices` com
`license_key = ''` só pode ter sido escrita por uma versão anterior (crash
entre o claim e a conclusão) — e **pode** haver uma licença órfã correspondente
em `pro_licenses`. O sistema **não reemite** automaticamente (o comprador teria
duas chaves por um pagamento); cada redelivery falha VISIVELMENTE com
`PaymentClaimStuckError`, log `payment claim stuck` e evento de auditoria
`payment.fulfillment_stuck`. Reconciliação manual:

1. Encontre a linha: `SELECT invoice_id FROM processed_invoices WHERE
   license_key = '';` e o log de auditoria correspondente.
2. Procure licença candidata: `SELECT key, plan, created_at FROM pro_licenses
   WHERE source IN ('btcpay','webln') ORDER BY created_at DESC;` e case a
   `created_at` com o timestamp de settlement da invoice no BTCPay.
3. Se a licença órfã EXISTE: entregue-a ao comprador (ou vincule-a,
   `UPDATE processed_invoices SET license_key = '<key>' WHERE invoice_id =
   '<id>';`) e **nunca** emita uma nova.
4. Se NÃO existe (crash antes do INSERT): a transação atômica garante que o
   claim também não existiria; se ainda assim o claim estiver vazio sem
   licença candidata, remova a linha legada (`DELETE FROM processed_invoices
   WHERE invoice_id = '<id>' AND license_key = '';`) e deixe a redelivery do
   webhook cumprir normalmente. Registre ambos os passos no issue.

Nunca torne o passo 4 rotina: ele existe apenas para linhas legadas. Após a
implantação do #565, um claim vazio persistente é sinal de intervenção manual
malfeita — investigue antes de apagar qualquer coisa.

---

## 🛰 Acesso Remoto (Tailscale)

O sidecar (`--profile tailscale`) transforma o servidor em **subnet router**:

- Anuncia a sub-rede local dos miners (`TS_ROUTES=192.168.1.0/24`), então o
  dashboard alcança `192.168.1.x` de qualquer lugar da tailnet.
- `tailscale serve --https=443` expõe o dashboard com **TLS automático** —
  sem abrir portas no roteador, sem port-forwarding, sem cert-manager.
- **O que o usuário consegue fazer remotamente**: ver dashboard, telemetria
  dos miners (hashrate, temp, eficiência), comandos de fleet, alertas.
- **Limitações honestas**:
  - O app expõe os miners **dentro da tailnet** — se você der acesso a
    terceiros, eles veem sua rede de mineração.
  - `tailscale serve` exige uma tailnet (plano gratuito suporta 3 usuários
    e até 100 dispositivos).
  - A sub-rede anunciada precisa de aprovação na admin console do Tailscale
    (subnet routes são review-required por padrão).

---

## 🔐 Revogar os tokens de agente de um tenant (Issue #582)

O token de agente (`CYPHER65_AGENT_TOKEN`) vive **365 dias**. Para invalidar
todos os tokens de um tenant sem rotacionar `SECRET_KEY` (que deslogaria todos
os usuários do dashboard):

**Pelo painel (Issue #584):** `Fleet → 🤖 CONNECT AGENT → ⛔ REVOKE AGENTS`, em
duas etapas — a confirmação diz o que para de funcionar antes de agir. Em caso
de 500 a confirmação fica aberta com o motivo e o botão vira `TRY AGAIN`.

**Por API:**

```bash
# logado no painel, o authFetch já manda o JWT do usuário
curl -X POST https://cypher65-war-room.onrender.com/api/agent/tokens/revoke \
  -H "Authorization: Bearer $JWT_DO_USUARIO"
# → {"success":true,"revoked_epoch":0,"active_epoch":1,...}
```

Depois disso, **todo** token já emitido para esse tenant é recusado com
`401 AGENT_TOKEN_REVOKED`. Para reconectar: `Fleet → CONNECT AGENT` gera um
token novo e você atualiza `CYPHER65_AGENT_TOKEN` no agente (Docker).

| Detalhe | Comportamento |
|---|---|
| Escopo | Só o tenant do chamador — ninguém revoga o de outro |
| Identidade | **`admin`** + credencial real numa instância de nuvem (a cunhagem é `member`) |
| Propagação | ≤ 5s (memo do epoch); persiste em SQLite, então sobrevive a restart/redeploy |
| Tokens anteriores a esta feature | Não têm o claim do epoch, contam como 0 → morrem no primeiro revoke (fail-closed) |
| Falha de escrita | **500**, nunca 200 — uma revogação que não persistiu não pode parecer sucesso |
| Falha de leitura | Vale o último valor conhecido; sem nenhum, libera (best-effort, igual à blacklist de `services/auth.py`) |

**Por que revogar exige mais que cunhar:** cunhar afeta só a credencial de quem
cunha; revogar derruba a frota **inteira** do tenant de uma vez e não tem
desfazer. Por isso `POST /api/agent/tokens/revoke` é `@role_required("admin")`
enquanto `POST /api/agent/token` continua `member` (Issue #586). Sem
`API_KEY`/`TENANT_API_KEYS` (modo aberto do self-host) o RBAC é no-op e a recusa
de um anônimo vem da identidade — 403 `AGENT_TOKEN_NEEDS_IDENTITY`.

**Por que não a blacklist existente:** `services/auth.revoke_token` exige a
**string** do token (não há enumeração), a lista em memória é FIFO-podada
(10 000 / guarda 5 000) e a persistência (`REVOKED_TOKENS_DB=1`) só retém as
revogações por **7d1h**. Para um token de 365 dias isso significa que a
revogação some antes do token — é o motivo de os agentes usarem epoch, e não a
blacklist.

**Sobre a blacklist de JWT de USUÁRIO (Issue #586):** `REVOKED_TOKENS_DB=1`
passou a estar no `render.yaml`, o que faz um logout sobreviver a restart do
processo. Retenção de 7d1h cobre o token de usuário mais longevo (refresh = 7d).
Custo medido: **+0,95 ms** por `verify_token` de token válido.

⚠️ A flag sozinha **não** entrega durabilidade: a tabela vive em `data/war_room.sqlite`, então
num free tier com disco efêmero ela só sobrevive a um redeploy se o backup
remoto do gist estiver ativo. `/api/healthz` reporta os dois em
`persistence.*` e `scripts/verify_production.py` reprova se faltar qualquer um
— é o sinal, não a esperança.

---

## 🔧 Configuração (`.env`)

| Variável | Default | Descrição |
|---|---|---|
| `BTC_ADDRESS` | — | Wallet a monitorar |
| `WORKER_NAME` | — | Worker no pool |
| `PORT` | `8765` | Porta HTTP |
| `RATE_LIMIT_PER_MINUTE` | `300` | Rate limit da API |
| `SECRET_KEY` | random | Assinatura de sessão |
| `API_KEY` / `TENANT_API_KEYS` | — | Auth básica / multi-tenant |
| `DEBUG_MOCK` | `0` | `1` apenas para demo local |
| `INFLUXDB_URL` / `TOKEN` / `ORG` / `BUCKET` | vazios | **Opção**: mirror de métricas |
| `CERT_FILE` / `KEY_FILE` | — | TLS opcional no app |
| `TAILSCALE_AUTH_KEY` / `LOCAL_SUBNET` | — | Usados pelo compose/install |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | — | **Web Push** (ver seção abaixo) |
| `VAPID_SUBJECT` | `mailto:admin@cypher65.local` | Contato do push service (mailto:) |

> ⚠ **NÃO configure `MRR_API_KEY` / `MRR_API_SECRET` / `BRAIINS_API_KEY` no `.env`**
> em um deploy **multi-tenant** (veja a seção "Credenciais por usuário" abaixo).

---

## 🔑 Credenciais por usuário (MRR/Braiins) — NUNCA chave global

**Regra do produto:** nenhuma chave MRR/Braiins existe como chave global ou
compartilhada. **Cada usuário configura a própria** no app
(`Settings ⚙ → MRR credentials` / `Braiins credentials`), e a chave fica
armazenada **criptografada em repouso** (Fernet derivada de `SECRET_KEY`) na
linha `tenant_settings` daquele tenant — nunca no código, nunca no `.env`,
nunca no repositório. (Sem `SECRET_KEY` em open self-host, as chaves são
armazenadas em texto plano — por isso **sempre** setar `SECRET_KEY` em
qualquer deploy com usuários.)

Como o app garante isso:

1. **Isolamento hermético por tenant** — os resolvers
   (`mrr_credentials`/`braiins_credentials`) leem **somente** as linhas do
   próprio tenant em `tenant_settings`. Env vars e a tabela global **nunca**
   são consultadas para um tenant nomeado — um usuário sem chave própria
   recebe vazio (`🔑` no painel), **nunca** a chave do operador.
2. **Env vars são só do tenant default (self-host)** — `MRR_API_KEY` /
   `MRR_API_SECRET` / `BRAIINS_API_KEY` afetam **apenas** a própria instância
   do operador (comportamento legado de self-host). Em deploy multi-tenant o
   boot **avisa** se elas existirem: remova-as do ambiente.
3. **Settings UI avisa override** — se uma env var estiver setada, o modal
   mostra "⚠ env var SOBRESCREVE o valor abaixo" para MRR e Braiins.
4. **Testes fixam a regra** — `test_named_tenant_without_own_key_never_inherits_env`
   garante que um tenant sem chave própria nunca herda env/global.

**Em deploy multi-tenant:** não definir nenhuma dessas env vars. Cada usuário
entra, abre Settings e adiciona a própria chave. O operador (tenant default)
usa as próprias chaves da mesma forma.

**Fluxo de validação por usuário** (passo a passo completo no guia do usuário,
`docs/AGENT_SETUP_GUIDE.md` → **Passo 5**):

1. **MRR**: `miningrigrentals.com → My Account → API Access` → gerar/copiar a
   **API key + secret** do site → `Settings ⚙ → MRR credentials` → **Salvar** →
   o painel RENTALS mostra as contagens reais (sem 🔑/⚠).
2. **Braiins**: `hashpower.braiins.com → API Tokens` → copiar o **owner token**
   → `Settings ⚙ → Braiins credentials` → **Salvar** → **🔑 TESTAR CHAVE
   BRAIINS** (verdict ok/rejected na hora, sem esperar o painel).
3. **Estados do painel**: 🔑 = chave não configurada · ⚠ = chave configurada
   mas **REJEITADA** pela API (regenerar no site do provider) · número = conta
   real OK.
4. **Bad Nonce (MRR)**: a chave salva é inválida/desatualizada — **regenerar**
   (copiar a antiga não resolve). Ver `Troubleshooting — Bad Nonce` abaixo.

## 📲 Web Push (VAPID) — Issue #15

Web Push de alertas (ex: auto-exclusão, worker offline) entrega para o browser
mesmo com a aba fechada. Fica **OFF** até o par VAPID ser configurado — sem ele
o frontend nem oferece subscrição e `notify_tenant_alert` degrada silencioso.

### 1. Gerar o par de chaves (uma vez)

```bash
pip install pywebpush
python -c "from py_vapid import Vapid; import base64; \
from cryptography.hazmat.primitives import serialization as S; \
v=Vapid(); v.generate_keys(); \
print(base64.urlsafe_b64encode(v.public_key.public_bytes(S.Encoding.X962, \
S.PublicFormat.UncompressedPoint)).rstrip(b'=').decode()); \
print(base64.urlsafe_b64encode(v.private_key.private_numbers() \
.private_value.to_bytes(32,'big')).rstrip(b'=').decode())"
# linha 1 = VAPID_PUBLIC_KEY · linha 2 = VAPID_PRIVATE_KEY
```

### 2. Setar no Render (dashboard → Environment)

| Variável | Valor | sync |
|---|---|---|
| `VAPID_PUBLIC_KEY` | pública (base64url) | `false` (fora do git) |
| `VAPID_PRIVATE_KEY` | **secreta** (base64url) | `false` |
| `VAPID_SUBJECT` | `mailto:voce@dominio.com` (opcional) | `false` |

As chaves **nunca** entram no git — o `render.yaml` as provisiona com
`sync: false` e o valor real vai só no Render dashboard.

### 3. Validar entrega real

1. Abra o dashboard no domínio **https** (Web Push exige contexto seguro).
2. O frontend registra o service worker e pede permissão automaticamente
   (apenas quando a rota `/api/push/vapid-key` retorna a chave).
3. Settings → alertas → **🧪 TESTAR ALERTA** — responde `push_targets >= 1`
   quando a entrega real chegou (mesmo payload que o sweep envia).
4. Se `push_targets: 0`, confira: https no navegador, permissão concedida,
   chaves batendo (a privada deve corresponder à pública) e `pywebpush`
   instalado (`requirements.txt` já o inclui).

### Arquitetura

`services/push_notifier.py` (VAPID + `pywebpush`) → `/api/push/subscribe`
(autenticado por JWT — Issue #115) → tabela `push_subscriptions` por tenant →
`notify_tenant_alert()` (sweep/auto-exclusão) → `static/sw.js` listener `push`
→ notificação OS com clique foca o dashboard.

---

## 📊 Camada de Dados (`core/data_layer.py`)

```python
from core.data_layer import write_metric, query_recent, query_historical

write_metric("192.168.1.50", "temperature", 61.5)          # SQLite (durable)
rows = query_recent("192.168.1.50", "temperature", minutes=15)   # cache 5min
hist = query_historical("192.168.1.50", "temperature", hours=24)
```

- **SQLite-first**: `metric_samples` com índice `(device_id, metric, ts)`.
- **Mirror opcional**: se `INFLUXDB_URL` setada, espelha best-effort.
- **Circuit breaker**: 3 falhas/60s → mirror desligado por 5min (retry automático).
- **Cache quente**: consultas recentes memoizadas por 5min.

---

## 🤖 Automação com Deadlock Prevention

`core/alerts/automation_engine.py` agora resolve **conflitos de ação no mesmo
device** em um ciclo:

- Pares conflitantes: `overclock/underclock`, `pause/resume`, `restart/poweroff`,
  `start/stop`.
- **Prioridade maior vence**; empate cancela **ambas** (log + auditoria
  `CANCELLED_BY_CONFLICT`).
- Adicione `priority` na regra para controlar quem ganha.

---

## 🧪 Testes

```bash
python -m pytest tests/ --cov=app --cov=helpers --cov=axe_fleet --cov=services --cov=core --cov-fail-under=80
node --test tests/test_app_js_core.js
npm run test:e2e        # Playwright
```

O CI (`ci.yml`) roda o gate completo + cobertura em todo push/PR para `master`.

---

## 📦 Atualizações

```bash
git pull
docker compose build cypher65-app
docker compose up -d
```

---

## 🔭 Observabilidade (custo $0 — Issue #30)

| Recurso | Como ativar | Notas |
|---|---|---|
| **Sentry** (erros + traces) | env: `SENTRY_DSN=...`, opcional `SENTRY_TRACES_SAMPLE_RATE=0.1`, `SENTRY_RELEASE`, `SENTRY_ENVIRONMENT` | `services/sentry_telemetry.py` (Issue #176) — request_id em breadcrumbs/events, release = git SHA, PII-safe; 5k errors/mês free |
| **Logs JSON** | env: `LOG_JSON=1` | `services/observability.py` — um JSON por linha, `jq`-able |
| **Boot health** | sempre | linha estruturada `[boot] ready` com port/worker/db |
| Admin CFO + pool stats | sempre | `/api/admin/sessions` (sessions, polls/s, fila, threads) |
| **Error rate local** (self-host) | sempre | `services/error_tracker.py` — todo ERROR/CRITICAL do log vira bucket por hora com `request_id`; view no Admin `/api/admin/error-rate` (funciona SEM Sentry) |

Matriz de decisão: Datadog/NewRelic são paid → **não adotados** (regra de ouro
CFO/CRO $0). OpenTelemetry é o caminho futuro (exporter OTLP → Sentry) quando
houver tração (gated por tração, ver `docs/AUDITORIA_ESTRATEGICA.md`).

Exemplo:
```bash
LOG_JSON=1 SENTRY_DSN=https://xxx@sentry.io/123 python app.py
# opcional: SENTRY_TRACES_SAMPLE_RATE=0.1 · SENTRY_ENVIRONMENT=cloud ·
# SENTRY_RELEASE=cypher65-war-room@<sha> (default: git short SHA do deploy)
```

---

## 🛡 Segurança

- `.env` **nunca** é commitado (gitignored); segredos ficam só no servidor.
- App bindado em `127.0.0.1` no compose — exposição pública só via Tailscale
  Serve (TLS) ou proxy reverso.
- Código roda como usuário não-root (`USER cypher` no Dockerfile).
- Sem chaves de wallet/seed no servidor — apenas endereços públicos.

## 🧯 Troubleshooting — MRR: `Not Authenticated - Invalid Key - Bad Nonce.`

**Sintoma:** o painel RENTALS mostra `Provider error: Not Authenticated -
Invalid Key - Bad Nonce.` (ou `API key rejected` com o mesmo motivo) para um
tenant com chave configurada no Settings.

**Causa raiz:** a **credencial MRR é inválida/desatualizada** (key/secret que
não batem mais com a conta) **ou o tracker de nonce da chave ficou preso** no
servidor do MRR (último nonce registrado acima do tempo atual, envenenado por
algum cliente com data futura). **NÃO é bug de concorrência** — os nonces já
são monotônicos desde a Issue #150 (fix #148/#150), idênticos ao cliente
oficial.

**Diagnóstico (por usuário, sem tocar no `.env`):**

```bash
python scripts/probe_mrr_api.py --check --key SUA_KEY --secret SEU_SECRET
# VALID  → credencial ok (o erro era transitório — tente de novo)
# INVALID → regenerar a chave (abaixo)
```

**Solução:** regenerar a **API key + secret** na conta MRR
(`miningrigrentals.com → My Account → API Access` — a chave nova nasce com
tracker de nonce zerado) e atualizar:

- **Tenants multi-usuário** → Settings → MRR credentials (cada usuário usa a
  PRÓPRIA chave — nunca a do operador);
- **Self-host** → `.env` (`MRR_API_KEY`/`MRR_API_SECRET`) + restart.

O painel agora classifica esse erro como **credencial rejeitada** e mostra
essa orientação diretamente no card/empty state (Issue #152).

---

MIT © 2026 [0xjc65eth](https://github.com/0xjc65eth)
