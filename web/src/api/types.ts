// Subconjunto do snapshot usado na fase 1. Fonte: services/snapshot_assembly.py
// (_build_snapshot). Nenhum valor é garantido: campos nuláveis ficam `| null`.
export interface SnapshotNetwork {
  height: number | null;
  difficulty: number | null;
  hashrate: number | null;
  stale: boolean;
  /** Alguns caminhos do poller marcam cache com _stale (39b-dashboard.js lê os dois). */
  _stale?: boolean;
}

export interface SnapshotBtcPrice {
  usd: number | null;
  stale: boolean;
  _stale?: boolean;
}

export interface Snapshot {
  /**
   * Unix em SEGUNDOS. `0` = nenhum poll do servidor ainda (app.py boota
   * latest_snapshot com ts: 0): idade desconhecida, nunca "agora". Ver
   * freshness() em telemetry/freshness.ts, que já mapeia 0 para desconhecido.
   */
  ts: number;
  // O formato depende do escopo do tenant: tenants nomeados recebem uma
  // resposta filtrada (routes/dashboard_routes.py) sem `worker` — ausente
  // (undefined), não null. Dicts de upstream; não tipados na fase 1.
  worker?: Record<string, unknown> | null;
  pool?: Record<string, unknown> | null;
  /** Workers reportados pela pool (static/src/39b-dashboard.js usa .length). */
  all_workers?: Array<Record<string, unknown>>;
  /** Equipamentos locais com telemetria (formato varia; ver services/sse.py). */
  axe_fleet?: Array<Record<string, unknown>>;
  /** Id da conta nomeada que recebeu este snapshot; ausente no modo operador (self-host). */
  tenant_scope?: string | null;
  network: SnapshotNetwork;
  btc_price: SnapshotBtcPrice;
  /**
   * Presente só para tenants nomeados (routes/dashboard_routes.py api_snapshot):
   * a resposta não traz worker/all_workers, que são do operador.
   * (tenant_scope está declarado acima.)
   */
  data_scope?: string;
}
