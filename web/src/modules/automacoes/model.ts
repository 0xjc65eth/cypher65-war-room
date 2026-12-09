// Modelo puro do Assistente (módulo Automações), somente leitura.
// Fonte: /api/snapshot — o mesmo contexto que o painel legado mostra ao lado
// do chat (static/src/40-app-logic.js, linhas ai-ctx-*) e o estado do
// Auto-Pilot (snapshot.auto_pilot.armed, services/snapshot_enrichment.py
// build_auto_pilot_context). Tenants nomeados recebem só
// PUBLIC_SNAPSHOT_KEYS (routes/dashboard_routes.py): worker, proximity e
// auto_pilot do operador não vêm. Ausente -> null, nunca 0 inventado.
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { formatDifficulty, formatHashrate, formatNumber, toFiniteNumber } from '../../ui/format';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const raw = (snap: Snapshot): Obj => snap as unknown as Obj;

export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export type SourceStatus = 'loading' | 'auth' | 'error' | 'ok';

export function sourceStatus(data: unknown, error: unknown): SourceStatus {
  if (data) return 'ok';
  if (error == null) return 'loading';
  return isAuthError(error) ? 'auth' : 'error';
}

export interface Item {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  note?: string;
  forceStale?: boolean;
}

export interface ContextoModel {
  scoped: boolean;
  items: Item[];
  /** null = o snapshot não trouxe o bloco auto_pilot (escopo ou ausente). */
  armed: boolean | null;
}

const flagged = (v: unknown) => isObj(v) && (v.stale === true || v._stale === true);

export function buildContexto(snap: Snapshot): ContextoModel {
  const r = raw(snap);
  const scoped = Boolean(snap.tenant_scope) || Boolean(snap.data_scope);
  const operatorNote = scoped ? 'dado do operador, não vem no snapshot desta conta' : undefined;
  const w = isObj(snap.worker) ? snap.worker : null;
  const noWorker = operatorNote ?? (w ? undefined : 'nenhum worker no snapshot');
  const net = snap.network ?? null;
  const netStale = flagged(net);

  const rate = toFiniteNumber(w?.hashrate, 0);
  const state = w == null ? null : rate != null && rate > 0 ? 'MINERANDO' : 'OCIOSO';
  const hr = formatHashrate(w?.hashrate);
  const best = formatDifficulty(w?.bestDifficulty);
  const nd = formatDifficulty(net?.difficulty);
  const nhr = formatHashrate(net?.hashrate);
  const height = toFiniteNumber(net?.height, 1);
  const usd = toFiniteNumber(snap.btc_price?.usd, 0);
  const usdValue = usd != null && usd > 0 ? usd : null;
  const fleet = Array.isArray(snap.axe_fleet) ? snap.axe_fleet.length : null;

  // chance_per_share_pct é FRAÇÃO (services/proximity.py) e vale 0.0 quando
  // desconhecida: só é valor com chance_per_share_raw positivo.
  const prox = isObj(r.proximity) ? r.proximity : {};
  const chanceRaw = toFiniteNumber(prox.chance_per_share_raw, 0);
  const chance = chanceRaw != null && chanceRaw > 0 ? toFiniteNumber(prox.chance_per_share_pct, 0) : null;

  const ap = isObj(r.auto_pilot) ? r.auto_pilot : null;
  const armed = ap && typeof ap.armed === 'boolean' ? ap.armed : null;

  return {
    scoped,
    armed,
    items: [
      { key: 'state', label: 'Estado', value: state, note: noWorker },
      { key: 'hr', label: 'Hashrate', value: hr?.value ?? null, unit: hr?.unit, note: noWorker },
      { key: 'best', label: 'Melhor share', value: best?.value ?? null, unit: best?.unit || undefined, note: noWorker ?? 'recorde passado · não aumenta a chance do próximo hash' },
      { key: 'net-diff', label: 'Dificuldade da rede', value: nd?.value ?? null, unit: nd?.unit || undefined, forceStale: netStale },
      { key: 'net-hr', label: 'Hashrate da rede', value: nhr?.value ?? null, unit: nhr?.unit, forceStale: netStale },
      { key: 'height', label: 'Altura', value: height != null ? `#${formatNumber(height, 0)}` : null, forceStale: netStale },
      { key: 'price', label: 'Preço BTC', value: usdValue != null ? `US$ ${formatNumber(usdValue, 2)}` : null, forceStale: flagged(snap.btc_price) },
      { key: 'fleet', label: 'Equipamentos', value: fleet != null ? String(fleet) : null, note: fleet == null ? 'frota ausente no snapshot' : 'com telemetria local' },
      {
        key: 'chance',
        label: 'Chance por share',
        value: chance != null ? formatNumber(chance * 100, 6) : null,
        unit: chance != null ? '%' : undefined,
        note: operatorNote ?? (chance != null ? 'estimativa estatística: dificuldade da share ÷ dificuldade da rede; cada hash é independente' : 'sem shares suficientes para estimar'),
      },
    ],
  };
}
