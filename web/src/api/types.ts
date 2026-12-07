// Subconjunto do snapshot usado na fase 1. Fonte: services/snapshot_assembly.py
// (_build_snapshot). Nenhum valor é garantido: campos nuláveis ficam `| null`.
export interface SnapshotNetwork {
  height: number | null;
  difficulty: number | null;
  hashrate: number | null;
  stale: boolean;
}

export interface SnapshotBtcPrice {
  usd: number | null;
  stale: boolean;
}

export interface Snapshot {
  /** Unix em SEGUNDOS. */
  ts: number;
  /** Dict de upstream (pool); formato não tipado na fase 1. */
  worker: Record<string, unknown> | null;
  pool: Record<string, unknown> | null;
  network: SnapshotNetwork;
  btc_price: SnapshotBtcPrice;
}
