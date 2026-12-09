# Inventário de dados reais para a vista 3D da frota (v3)

Data: 2026-12-08. Base: `claude/v3-console-d` @ 41ef0ea. Branch: `claude/team-backend`.
Regra: o 3D mostra só estado real e conexões reais. Ausente = omitido/null, nunca inventado.

## 1. `GET /api/axe-fleet/health`

- Builder: `axe_fleet/routes.py::fleet_health`.
- Auth: `@require_tenant` + `@_role_required("viewer")`. Leitura `registry.list_devices(tenant_id=..., with_telemetry=True)`, ou seja, isolada por tenant.
- Cadência: poll do servidor `AXE_POLL_INTERVAL=60s` (`services/state.py`). Agente local: `CYPHER65_POLL_INTERVAL` (padrão 30s), heartbeat a cada 30s, TTL do servidor 90s. O front faz polling a cada 15s.
- Vale para tenants nomeados: sim. Os devices `agent_managed` chegam pelo agente local do tenant.
- Envelope: `fleet_stats`, `device_health[]`, `groups{online,warning,offline}` (listas de ids) e `agent{alive,last_seen,scan|null}`.

### Campos de cada `device_health[]`

Sempre presentes. O valor pode ser `""` ou `null`.

- Identidade: `id`, `name`, `model`, `manufacturer`, `firmware`, `firmware_version`, `ip_address`, `hostname`.
- Estado: `status`, `health_score`, `issues[]`, `advice[]`, `capabilities[]` (comandos suportados), `latency_ms` (null se offline ou agent_managed), `telemetry_quarantine|null`, `last_seen`.
- **Novos (este branch):**
  - `agent_managed: bool`.
  - `pool: {provider_id,label,kind,chain,host,has_stats_api} | null`.
- `telemetry` (é `{}` quando não há amostra confiável):
  - Hashrate: `hashrate_hs`, `hashrate_str`, `last_known_hashrate_hs`, `hashrate_loss_baseline_hs`, `hashrate_1m/10m/1h`.
  - Temperaturas: `temperature`, `temp_asic`, `temp_vreg`. `chip_temp` e `vr_temp` existem no payload, mas o extrator AxeOS não os produz (na prática, null).
  - Energia e clock: `power_watts`, `frequency_mhz`, `voltage_mv`.
  - Ventilação e rede: `fan_speed` (%), `fan_rpm`, `wifi_rssi`, `free_heap`.
  - Shares e erros: `best_diff`, `pool_diff`, `last_share_ts`, `shares_accepted/rejected/stale`, `hw_error_pct`.
  - Eficiência: `efficiency_jth`, `efficiency_calc`.
  - Pool: `stratum_status`, `pool_url`, `pool_user`.
  - Tempo: `uptime_seconds`, `uptime_str`, `ts`, `age_seconds`.
  - **Novos:** `expected_hashrate`, `best_session_diff`, `voltage_actual_mv`, `current_ma`.

### Não presentes

- `asic_model` separado. `model` só cai para `ASICModel` quando o firmware não envia `model`.
- `mac`. Existe em `axe_devices.mac_address`, mas não é emitido; não é necessário para o 3D.
- `mining_paused` e `hw_errors` (contagem).
- id de tomada, estado de tomada, id de agente.

## 2. `GET /api/axe-fleet/devices/<id>/chart-data`

- Auth: tenant + viewer. Retorna 404 se o device não for do tenant.
- `series`: `ts`, `hashrate_hs`, `temperature`, `fan_rpm`, `power_watts`, `efficiency_jth`, `shares_accepted`, `shares_rejected`, `hw_error_pct`, `voltage_mv`, `frequency_mhz`. Também `device_id`, `device_name` e `count`. Padrão de 120 pontos.

## 3. `GET /api/alerts`

- Arquivo: `routes/alerts_routes.py::api_alerts`. Usa `@require_tenant`, sem `role_required`. Filtra `active=1 AND tenant_id=?`.
- Campos: `id`, `ts`, `severity`, `category`, `message`, `device_id`, `alert_type`, `is_acknowledged`, `is_active`, `meta`.
- Vínculo com o device: só quando `alert_type == "fleet"` (`core/alerts/fleet_alerts.py`, por tenant). Nesse caso o `device_id` é o id da frota axe.
  - `snapshot` (user_polling) e `rental_delivery` gravam `device_id=""`.
  - `threshold` (AlertEngine sobre o core registry) usa ids do core registry, que não são garantidos.

## 4. Snapshot (`services/snapshot_assembly.py`, `/api/snapshot`, `/api/session-snapshot`)

- `/api/snapshot` (`routes/dashboard_routes.py`) dá ao tenant nomeado apenas chaves públicas + `axe_fleet` filtrado. Ficam de fora `pool_detection` e `pool_worker` (Issue #576).
- `/api/session-snapshot` monta `_build_snapshot(address, tenant_id)` e chama `pool_detection.attach_to_snapshot`. Retorna **um** pool (o reporte mais recente do tenant), não um por device.

## 5. Pools por device

- `services/pool_detection.py`: `asic_pool_report` lê a telemetria mais recente com `pool_url` do tenant, ou seja, um único pool.
- `services/pool_intelligence.detect_provider(pool_url)` é puro (sem rede): consulta o registro de provedores. Retorna `provider_id`, `label`, `kind` (`solo|pool|both|null`), `chain`, `host`, `has_stats_api`. Host não registrado vira `provider_id="unknown"` com `label` = host cru.
- **Fechado neste branch:** `device.pool` agora é calculado por device em `/health` a partir do próprio `pool_url`. As estatísticas do pool (rede) **não** foram adicionadas ao `/health`.

## 6. Tomadas inteligentes (`services/tuya_adapter.py`, `services/power_outlet.py`)

- Rotas:
  - `GET /api/axe-fleet/power-plugs` (viewer). Chamada viva ao Tuya Cloud. Sem credenciais, retorna `configured:false`.
  - `/power-plugs/<id>/status|on|off|toggle`.
  - `POST /miners/<id>/power-cycle`, com `plug_id` no corpo.
- Campos dos plugs: `id`, `name`, `online`, `state`, `vendor`, `category`, `product_id`, `model`. O status traz `state` e `power_watts`.
  - Bug menor: `cur_power=0` vira `None` por causa de `if val`.
- **Não existe mapeamento persistido device↔plug.** A aresta device→tomada não pode ser desenhada.

## 7. Agente local (`agent/`, `services/agent_tokens.py`, rotas `/api/agent/*`)

- Presença por tenant (em memória, `agent_presence`): `alive`, `last_seen`, `scan`. **Um agente por tenant, sem id.**
- `axe_devices.agent_managed` marca os devices empurrados pelo agente. **Agora emitido em `/health`.** Aresta device→agente: `agent_managed && agent.alive`.
- `agent_tokens.py` trata só de revogação de tokens. Não traz dado de topologia.

## 8. Tailscale (`services/tailscale_adapter.py`, `GET /api/tailscale`)

- `@require_tenant`. Reporta o status do **host do servidor**: `tailscale_installed`, `connected`, `ip`, `hostname`, `magic_dns_name`, `online`, `last_seen`, `error`, `checked_at`.
- Não é por device nem por tenant. Não serve para o 3D.

## 9. Scanner LAN (`services/lan_scanner.py`, `POST /api/network/scan`, `POST /api/axe-fleet/scan`)

- Job sob demanda, com guarda SaaS. O agente reporta o resumo do scan em `agent.scan`.
- Não é um feed de estado. Não gera arestas.

## 10. Thermal timeline (`services/thermal_timeline.py`, `/api/thermal-timeline`)

- Tenant + viewer.
- `/api/thermal-timeline/devices` retorna `{devices:[{id,name}],truncated}`.
- `/api/thermal-timeline?device_id=&hours=1|6|24` retorna `samples`, `markers`, `maintenance_context`, `state`, `latest_sample_ts`, `age_seconds`, `stale_after_s`, `coverage`.
- Histórico por device. Útil para um painel de detalhe, não para arestas.

## 11. SSE (`services/sse.py`, `GET /api/stream`)

- **Sem auth de tenant.** Transmite o snapshot global do operador a cada poll (cerca de 3s de keepalive).
- Não usar para tenants nomeados.

## Conexões reais desenháveis

| Aresta | Fonte | Condição |
|---|---|---|
| device → pool | `device.pool.host` / `provider_id` | `pool != null` |
| device → agente | `device.agent_managed` + `agent.alive` | `agent_managed == true` |
| alerta → device | `alert.device_id` | `alert_type == "fleet"` e id igual |
| device → tomada | — | **não presente** |

## Propostas RED (não implementadas)

1. **Mapeamento device↔tomada:** coluna `plug_id` em `axe_devices`, ou tabela `axe_device_outlets(tenant_id, device_id, plug_id, vendor)`.
   - É mudança de schema/migração, por isso RED.
   - Permitiria a aresta device→tomada e removeria a necessidade de enviar `plug_id` no power-cycle.
2. **Identidade de agente:** gravar `agent_id` (por token) no device e na presença, para suportar mais de um agente por tenant. Envolve tokens e schema, por isso RED.
3. **`/api/stream` por tenant:** o SSE hoje é global e sem auth. Escopá-lo por tenant envolve auth, por isso RED.
4. **`/api/alerts` sem `role_required`:** avaliar se deve exigir viewer. Mudança de auth, por isso RED.
