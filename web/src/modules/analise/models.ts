// Modelos puros das seções do módulo Análise (somente leitura).
// Cada builder espelha um renderer do painel atual, sem copiar os defeitos
// (zeros inventados, mistura de métricas, textos em inglês):
// - worker: renderHero + renderHostCore (static/src/39b-dashboard.js)
// - pool: renderPool + poolDetectionView + poolLastBlock (39b-dashboard.js)
// - rede: renderNetwork (39b) + renderBtcPrices (41-automations.js)
// - halving / taxas: renderHalving / renderMempoolFees (41-automations.js)
// Os demais (diagnósticos, cenários, participação, marcos, ranking) estão em
// models2.ts. Tudo vem de /api/snapshot.
import type { Snapshot } from '../../api/types';
import { formatDifficulty, formatHashrate, formatNumber, groupDigits, toUnixSeconds } from '../../ui/format';
import { formatAge } from '../../telemetry/freshness';
import { flagged, isObj, num, obj, raw, scopedOut, str, type Item } from './snapshot';

const GENESIS_TS = 1231006505;

export interface SectionModel {
  /** Campo do operador retirado do snapshot do tenant nomeado. */
  scoped: boolean;
  /** Bloco ausente/vazio no snapshot (não é erro de rede). */
  empty: string | null;
  items: Item[];
}

const hr = (key: string, label: string, v: unknown, note?: string, forceStale?: boolean): Item => {
  const h = formatHashrate(v);
  return { key, label, value: h?.value ?? null, unit: h?.unit, note, forceStale };
};
const diff = (key: string, label: string, v: unknown, note?: string, forceStale?: boolean): Item => {
  const d = formatDifficulty(v);
  return { key, label, value: d ? d.value.replace('.', ',') : null, unit: d?.unit || undefined, note, forceStale };
};
const height = (v: unknown): string | null => {
  const n = num(v, 1);
  return n == null ? null : `#${groupDigits(n)}`;
};

/** Probabilidade minúscula sem arredondar para zero: notação científica pt-BR. */
export function tinyPct(pct: number | null): string | null {
  if (pct == null) return null;
  if (pct !== 0 && Math.abs(pct) < 1e-6) return pct.toExponential(2).replace('.', ',');
  return formatNumber(pct, 6);
}

// ── worker ───────────────────────────────────────────────────────────────
export function buildWorker(snap: Snapshot, nowSec: number): SectionModel & { state: string | null } {
  if (scopedOut(snap, 'worker')) return { scoped: true, empty: null, items: [], state: null };
  const r = raw(snap);
  const w = isObj(snap.worker) ? snap.worker : null;
  const stale = flagged(w);
  const net = snap.network;
  const rate = w ? num(w.hashrate, 0) : null;
  const last = w ? toUnixSeconds(w.lastSubmission) : null;
  const lastAge = last == null || last - nowSec > 300 ? null : Math.max(0, nowSec - last);
  const state = rate == null ? null : rate > 0 ? 'MINERANDO' : 'OCIOSO';
  const noWorker = w ? undefined : 'nenhum worker no snapshot';

  const fleet = Array.isArray(snap.axe_fleet) ? snap.axe_fleet.filter(isObj) : null;
  const online = fleet ? fleet.filter((d) => str(d.status).toUpperCase() === 'ONLINE').length : 0;

  // proximity.chance_per_share_pct é FRAÇÃO (services/proximity.py) e vale 0.0
  // quando desconhecida: só é valor se chance_per_share_raw for positivo.
  const prox = obj(r.proximity);
  const chanceRaw = num(prox.chance_per_share_raw, 0);
  const chance = chanceRaw && chanceRaw > 0 ? num(prox.chance_per_share_pct, 0) : null;
  const alerts = Array.isArray(r.alerts_recent) ? r.alerts_recent.length : null;

  return {
    scoped: false,
    empty: w ? null : 'Nenhum worker no snapshot: a pool ainda não reportou o minerador desta carteira.',
    state,
    items: [
      hr('hashrate', 'Hashrate do worker', w?.hashrate, noWorker ?? 'reportado pela pool', stale),
      diff('best', 'Melhor share', w?.bestDifficulty, noWorker ?? 'recorde passado · não aumenta a chance do próximo hash', stale),
      {
        key: 'last',
        label: 'Última share',
        value: lastAge == null ? null : formatAge(lastAge),
        note: noWorker ?? (lastAge == null ? 'horário da última share indisponível' : 'intervalos acima de 5 min podem indicar falha de conexão'),
        forceStale: stale,
      },
      {
        key: 'state',
        label: 'Estado',
        value: state,
        note: state == null ? (noWorker ?? 'hashrate indisponível') : state === 'MINERANDO' ? 'ativo' : 'conectado · sem shares',
        forceStale: stale,
      },
      hr('net-hashrate', 'Hashrate da rede', net?.hashrate, 'estimado pela dificuldade', flagged(net)),
      { key: 'height', label: 'Altura da rede', value: height(net?.height), forceStale: flagged(net) },
      {
        key: 'fleet',
        label: 'Saúde da frota local',
        value: fleet && fleet.length ? `${online}/${fleet.length}` : null,
        unit: fleet && fleet.length ? 'online' : undefined,
        note: fleet == null ? 'frota local fora do snapshot' : fleet.length ? 'equipamentos locais com telemetria' : 'nenhum equipamento local no snapshot',
      },
      {
        key: 'pblock',
        label: 'P(bloco) por share · modelo',
        value: chance == null ? null : tinyPct(chance * 100),
        unit: chance == null ? undefined : '%',
        note:
          chance == null
            ? 'probabilidade por share indisponível'
            : 'estimativa estatística (hashes independentes) · não é prazo',
      },
      {
        key: 'alerts',
        label: 'Alertas recentes',
        value: alerts == null ? null : String(alerts),
        note: alerts == null ? 'lista de alertas fora do snapshot' : alerts ? 'ativos no snapshot' : 'nenhum alerta (não prova saúde dos equipamentos)',
      },
    ],
  };
}

// ── pool ─────────────────────────────────────────────────────────────────
/** Port de poolLastBlock (39b-dashboard.js): altura e horário separados. */
export function poolLastBlock(pool: unknown, nowSec: number): { height: number | null; timestamp: number | null } {
  const p = obj(pool);
  const n = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN);
  const h = (v: unknown) => {
    const x = n(v);
    return Number.isSafeInteger(x) && x > 0 && x < GENESIS_TS ? x : null;
  };
  const legacy = n(p.lastBlockTime);
  const blockHeight = h(p.lastBlockHeight ?? p.lastBlock ?? p.lastBlockTime);
  let ts = n(p.lastBlockTimestamp ?? (legacy >= GENESIS_TS ? legacy : null));
  if (ts >= 1e12) ts /= 1000;
  if (!Number.isFinite(ts) || ts < GENESIS_TS || ts > nowSec) return { height: blockHeight, timestamp: null };
  return { height: blockHeight, timestamp: ts };
}

export interface PoolDetection {
  provider: string;
  providerSub: string;
  chain: string;
  chainSub: string;
  sourceLabel: string;
  sourceSub: string;
  accent: 'degraded' | 'unknown' | '';
}

const POOL_SOURCE_LABELS: Record<string, string> = { api: 'API DA POOL', asic: 'ASIC' };
const POOL_KIND_LABELS: Record<string, string> = { solo: 'SOLO', pool: 'POOL', both: 'SOLO/POOL' };

/** Port de poolDetectionView (39b-dashboard.js, Issue #574). null = nada reportado. */
export function poolDetection(snap: Snapshot): PoolDetection | null {
  const r = raw(snap);
  const det = isObj(r.pool_detection) ? r.pool_detection : null;
  const worker = isObj(r.pool_worker) ? r.pool_worker : null;
  if (!det && !worker) return null;
  const d = det ?? {};
  const w = worker ?? {};
  const host = str(d.host);
  const known = str(d.provider_id) !== '' && d.provider_id !== 'unknown';
  const provider = str(d.label) || str(w.label) || host || 'não identificada';
  const kind = POOL_KIND_LABELS[str(w.kind) || str(d.kind)] || '';
  const providerSub = [host, kind, known ? '' : 'fora do registro'].filter(Boolean).join(' · ') || 'sem host reportado';
  const chainSource = str(d.chain_source);
  const chain = (str(w.chain) || str(d.chain)).toUpperCase();
  const chainSub = !chain
    ? 'não declarada · o endereço não distingue BTC de BSV'
    : chainSource === 'provider_registry'
      ? 'pool do registro'
      : chainSource === 'host_label'
        ? 'pelo host do ASIC'
        : 'declarada';
  const rawSource = str(w.source).toLowerCase();
  const source = POOL_SOURCE_LABELS[rawSource] ? rawSource : '';
  const apiMiss = d.has_stats_api === true && source === 'asic';
  return {
    provider,
    providerSub,
    chain: chain || 'não declarada',
    chainSub,
    sourceLabel: source ? POOL_SOURCE_LABELS[source] : '—',
    sourceSub: apiMiss
      ? 'API da pool não respondeu'
      : source === 'asic'
        ? 'pool sem API pública'
        : source === 'api'
          ? 'dados públicos da pool'
          : 'sem leitura',
    accent: apiMiss ? 'degraded' : known ? '' : 'unknown',
  };
}

export function buildPool(snap: Snapshot, nowSec: number): SectionModel & { staleText: string | null; detection: PoolDetection | null } {
  const r = raw(snap);
  const pool = isObj(snap.pool) ? snap.pool : null;
  const stale = flagged(pool);
  const since = pool ? toUnixSeconds(pool._stale_since_ts) : null;
  const staleText = stale ? `dados em cache${since != null && since <= nowSec ? ` · ${formatAge(nowSec - since)}` : ''}` : null;
  const last = poolLastBlock(pool, nowSec);
  const work = pool ? num(pool.workSinceLastBlock, 0) : null;
  const luck = obj(r.luck_estimate);
  const ratio = num(luck.round_progress_pct, 0) ?? (pool ? num(pool.workPct, 0) : null);
  const workers = pool ? num(pool.workers, 0) : null;
  const users = pool ? num(pool.users, 0) : null;
  const missing = pool ? undefined : 'pool fora do snapshot';
  return {
    scoped: false,
    empty: pool ? null : 'A pool ainda não foi lida pelo servidor.',
    staleText,
    detection: poolDetection(snap),
    items: [
      hr('hashrate', 'Hashrate da pool', pool?.hashrate, missing ?? 'agregado', stale),
      {
        key: 'workers',
        label: 'Workers / usuários',
        value: workers == null && users == null ? null : `${workers == null ? '—' : groupDigits(workers)} / ${users == null ? '—' : groupDigits(users)}`,
        note: missing ?? 'reportados pela pool',
        forceStale: stale,
      },
      diff('high', 'Maior dificuldade', pool?.highestDiff ?? pool?.highestDifficulty, missing ?? 'recorde da pool', stale),
      {
        key: 'last-block',
        label: 'Último bloco da pool',
        value: height(last.height),
        note: missing ?? (last.timestamp == null ? 'horário indisponível' : `encontrado ${formatAge(nowSec - last.timestamp)}`),
        forceStale: stale,
      },
      diff('work', 'Trabalho desde o bloco', work && work > 0 ? work : null, missing ?? 'trabalho acumulado da rodada', stale),
      {
        key: 'ratio',
        label: 'Trabalho da rodada / alvo da rede',
        value: ratio == null ? null : formatNumber(ratio, 2),
        unit: ratio == null ? undefined : '%',
        note: 'retrospectivo · o trabalho passado não altera a chance do próximo hash',
        forceStale: stale,
      },
    ],
  };
}

// ── rede ─────────────────────────────────────────────────────────────────
const CURRENCIES: { code: string; key: string }[] = [
  { code: 'USD', key: 'usd' },
  { code: 'BRL', key: 'brl' },
  { code: 'EUR', key: 'eur' },
  { code: 'GBP', key: 'gbp' },
  { code: 'JPY', key: 'jpy' },
  { code: 'KRW', key: 'krw' },
  { code: 'CNY', key: 'cny' },
];

export function buildRede(snap: Snapshot): SectionModel {
  const net = snap.network;
  const price = obj(snap.btc_price);
  const netStale = flagged(net);
  const priceStale = flagged(price);
  return {
    scoped: false,
    empty: null,
    items: [
      { key: 'height', label: 'Altura', value: height(net?.height), note: netStale ? 'dados em cache' : undefined, forceStale: netStale },
      diff('diff', 'Dificuldade', net?.difficulty, netStale ? 'dados em cache' : undefined, netStale),
      hr('hashrate', 'Hashrate', net?.hashrate, netStale ? 'dados em cache' : 'estimado pela dificuldade', netStale),
      ...CURRENCIES.map(({ code, key }): Item => {
        const v = num(price[key]);
        const ok = v != null && v > 0;
        return {
          key: `btc-${key}`,
          label: `BTC / ${code}`,
          value: ok ? formatNumber(v, 0) : null,
          unit: ok ? code : undefined,
          note: ok ? (priceStale ? 'preço em cache' : undefined) : 'cotação ausente no snapshot',
          forceStale: priceStale,
        };
      }),
    ],
  };
}

// ── halving ──────────────────────────────────────────────────────────────
const BTC_REWARD = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 8 });

export function buildHalving(snap: Snapshot): SectionModel & { epoch: string | null; pct: number | null } {
  const h = obj(raw(snap).halving);
  const blocks = num(h.blocks_remaining, 0);
  const days = num(h.estimated_days_remaining, 0);
  const avg = num(h.avg_block_time_s, 0);
  const cur = num(h.current_reward_btc, 0);
  const next = num(h.next_reward_btc, 0);
  const pct = num(h.pct_complete, 0);
  const has = blocks != null;
  return {
    scoped: false,
    empty: has ? null : 'Halving ainda não calculado: o servidor precisa da altura da rede.',
    epoch: str(h.epoch_label) || null,
    pct,
    items: [
      { key: 'blocks', label: 'Blocos restantes', value: blocks == null ? null : groupDigits(blocks), note: 'até o próximo halving (regra de 210 000 blocos)' },
      {
        key: 'days',
        label: 'Dias · estimativa',
        value: days == null ? null : formatNumber(days, 0),
        unit: days == null ? undefined : 'dias',
        note:
          days == null
            ? 'sem estimativa'
            : `estimativa a ${avg == null ? 'tempo médio desconhecido' : `${formatNumber(avg, 1)} s/bloco (média observada)`} · não é data garantida`,
      },
      { key: 'cur', label: 'Recompensa atual', value: cur == null ? null : BTC_REWARD.format(cur), unit: cur == null ? undefined : 'BTC/bloco' },
      { key: 'next', label: 'Próxima recompensa', value: next == null ? null : BTC_REWARD.format(next), unit: next == null ? undefined : 'BTC/bloco', note: 'após o halving' },
      { key: 'next-height', label: 'Próximo halving na altura', value: height(h.next_height) },
      {
        key: 'pct',
        label: 'Época concluída',
        value: pct == null ? null : formatNumber(pct, 2),
        unit: pct == null ? undefined : '%',
        note: 'blocos da época atual / 210 000',
      },
    ],
  };
}

// ── taxas ────────────────────────────────────────────────────────────────
const FEES: { key: string; label: string; note: string }[] = [
  { key: 'economyFee', label: 'Econômica', note: 'sem pressa' },
  { key: 'hourFee', label: 'Em ~1 hora', note: 'estimativa do mempool' },
  { key: 'halfHourFee', label: 'Em ~30 min', note: 'estimativa do mempool' },
  { key: 'fastestFee', label: 'Mais rápida', note: 'próximo bloco (estimativa)' },
  { key: 'minimumFee', label: 'Mínima', note: 'piso de retransmissão' },
];

export function buildTaxas(snap: Snapshot): SectionModel {
  const f = obj(raw(snap).mempool_fees);
  const items = FEES.map(({ key, label, note }): Item => {
    const v = num(f[key], 0);
    return { key, label, value: v == null ? null : formatNumber(v, v % 1 ? 1 : 0), unit: v == null ? undefined : 'sat/vB', note: v == null ? 'ausente no snapshot' : note };
  });
  return {
    scoped: false,
    empty: items.every((i) => i.value == null) ? 'Taxas do mempool indisponíveis: a fonte externa não respondeu.' : null,
    items,
  };
}

