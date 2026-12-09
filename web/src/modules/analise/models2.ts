// Modelos puros (parte 2) do módulo Análise, todos de /api/snapshot:
// - diagnósticos: renderCommandCenter (static/src/41-automations.js), cartões
//   de helpers.build_command_center. Só navegação; nunca uma URL externa.
// - cenários: profitModeView/renderProfitability (static/src/42-probability.js),
//   dados de services/poll_compute.compute_profitability. Estimativas.
// - participação: renderNetworkGauge (42-probability.js), network_share_gauge
//   e luck_estimate de services/polling.py.
// - marcos: renderMilestones (42-probability.js), poll_compute.build_milestones.
// - ranking: resetLeaderboardFromSnapshot/renderLeaderboard (41-automations.js).
import type { Snapshot } from '../../api/types';
import { MODULES } from '../../nav/registry';
import { formatNumber, groupDigits } from '../../ui/format';
import { tinyPct } from './models';
import { isObj, num, obj, raw, scopedOut, secsToHuman, shortAddr, str, type Item, type Obj } from './snapshot';

// ── diagnósticos ─────────────────────────────────────────────────────────
export type Severity = 'crit' | 'gold' | 'warn' | 'info';

export interface DiagCard {
  id: string;
  severity: Severity;
  title: string;
  message: string;
  action: string;
  /** Rota v3 relativa ao basename (ex.: "/equipamentos/telemetria") ou null. */
  route: string | null;
}

/** Destino por módulo do legado quando o painel não tem seção v3 equivalente. */
const TARGET_ROUTE: Record<string, string> = {
  fleet: '/equipamentos/telemetria',
  probability: '/modelos/best-share',
  market: '/hash-market/matriz',
  automations: '/automacoes/assistente',
};

const ACTION_TEXT: Record<string, string> = {
  'VER FLEET': 'VER FROTA',
  'VER PROBABILITY': 'VER PROBABILIDADE',
  'VER MARKET': 'VER MERCADO',
  'VER AUTOMATIONS': 'VER AUTOMAÇÕES',
};

/** Rota v3 do painel do legado: a seção cujo legacyAnchor é o painel. */
export function routeForPanel(panel: string, target: string): string | null {
  if (panel) {
    for (const m of MODULES) {
      const s = m.sections.find((x) => x.legacyAnchor === panel);
      if (s) return `/${m.id}/${s.id}`;
    }
  }
  return TARGET_ROUTE[target] ?? null;
}

export function buildDiagnosticos(snap: Snapshot): { scoped: boolean; cards: DiagCard[] | null } {
  if (scopedOut(snap, 'command_center')) return { scoped: true, cards: null };
  const list = raw(snap).command_center;
  if (!Array.isArray(list)) return { scoped: false, cards: null };
  const cards = list
    // Mesmo filtro do legado: nada comercial, nada com URL.
    .filter((c): c is Obj => isObj(c) && c.id !== 'affiliate_buy' && !c.url)
    .map((c): DiagCard => {
      const sev = str(c.severity).toLowerCase();
      const action = str(c.action) || 'IR';
      return {
        id: str(c.id) || 'card',
        severity: (['crit', 'gold', 'warn', 'info'].includes(sev) ? sev : 'info') as Severity,
        title: str(c.title) || 'Atenção',
        message: str(c.message),
        action: ACTION_TEXT[action] ?? action,
        route: routeForPanel(str(c.panel), str(c.target)),
      };
    });
  return { scoped: false, cards };
}

// ── cenários ─────────────────────────────────────────────────────────────
export type Mode = 'pool' | 'solo' | 'rental' | 'lender';
export const MODES: { id: Mode; label: string }[] = [
  { id: 'pool', label: 'Pool' },
  { id: 'solo', label: 'Solo' },
  { id: 'rental', label: 'Aluguel' },
  { id: 'lender', label: 'Arrendar' },
];

const FIAT = ['USD', 'BRL', 'EUR', 'GBP', 'JPY', 'KRW', 'CNY'];

export interface CenariosModel {
  status: 'scoped' | 'empty' | 'unavailable' | 'ok';
  reason: string | null;
  currency: string;
  items: Item[];
  extra: Item[];
  fiatRow: Item[];
  cost: { configured: boolean; text: string };
  share: string | null;
  feeInfo: string | null;
}

const UNAVAILABLE_TEXT: Record<string, string> = {
  'no hashrate or network hashrate': 'sem hashrate do worker ou da rede',
};

function fiatOf(m: unknown, cur: string): number | null {
  return num(obj(m)[cur]);
}

const signed = (n: number, digits: number) => `${n < 0 ? '−' : ''}${formatNumber(Math.abs(n), digits)}`;

/**
 * Custo: só a configuração que o backend leu (honestCostText do legado).
 * cost_per_kwh NÃO é usado: o backend o preenche com 0,10 por padrão.
 */
export function costText(p: Obj): { configured: boolean; text: string } {
  const mode = str(p.cost_mode);
  const watts = num(p.cost_power_watts, 0);
  const tariff = num(p.cost_tariff_per_kwh, 0);
  const rental = num(p.cost_rental_usd_per_th_day, 0);
  if (mode === 'power' && watts && tariff) {
    return { configured: true, text: `energia: US$ ${formatNumber(tariff, 4)}/kWh · ${formatNumber(watts, 0)} W` };
  }
  if (mode === 'rental' && rental) return { configured: true, text: `aluguel: US$ ${formatNumber(rental, 2)}/TH·dia` };
  return { configured: false, text: 'custo não configurado' };
}

export function buildCenarios(snap: Snapshot, mode: Mode): CenariosModel {
  const base: CenariosModel = {
    status: 'ok',
    reason: null,
    currency: 'USD',
    items: [],
    extra: [],
    fiatRow: [],
    cost: { configured: false, text: 'custo não configurado' },
    share: null,
    feeInfo: null,
  };
  if (scopedOut(snap, 'profitability')) return { ...base, status: 'scoped' };
  const p = obj(raw(snap).profitability);
  if (!Object.keys(p).length) return { ...base, status: 'empty', reason: 'o servidor ainda não calculou cenários' };
  const cost = costText(p);
  const curRaw = str(p.active_currency_val).toUpperCase();
  const cur = FIAT.includes(curRaw) ? curRaw : 'USD';
  if (p.net_btc_per_day_pool == null && p.unavailable_reason) {
    const r = str(p.unavailable_reason);
    return { ...base, status: 'unavailable', reason: UNAVAILABLE_TEXT[r] ?? r, cost, currency: cur };
  }

  let btcDay: number | null;
  let fiatDay: unknown;
  let fiatMonth: unknown;
  let threshold: Item;
  const extra: Item[] = [];
  const usdTh = (key: string, label: string, v: number | null, note: string): Item => ({
    key,
    label,
    value: v == null ? null : formatNumber(v, 4),
    unit: v == null ? undefined : 'USD/TH·dia',
    note,
  });

  if (mode === 'solo') {
    btcDay = num(p.net_btc_per_day_solo);
    fiatDay = p.fiat_per_day_solo;
    fiatMonth = p.fiat_per_month_solo;
    const days = num(p.solo_expected_time_to_block_days, 0);
    const interval = secsToHuman(days == null ? null : days * 86400);
    threshold = {
      key: 'threshold',
      label: 'Intervalo médio · modelo',
      value: interval,
      note: interval ? 'média estatística entre blocos · não é prazo nem contagem regressiva' : 'sem dados de solo',
    };
    const pct = (key: string, label: string, v: unknown, window: string): Item => {
      const n = num(v, 0);
      return { key, label, value: tinyPct(n), unit: n == null ? undefined : '%', note: `P(≥1 bloco) em ${window} · hashes independentes` };
    };
    const blocksYear = num(p.solo_expected_blocks_per_year, 0);
    extra.push(
      pct('p-day', 'P(bloco) hoje · modelo', p.solo_p_day_pct, '1 dia'),
      pct('p-year', 'P(bloco) em 1 ano · modelo', p.solo_p_year_pct, '365 dias'),
      pct('p-5y', 'P(bloco) em 5 anos · modelo', p.solo_p_5year_pct, '5 anos'),
      {
        key: 'blocks-year',
        label: 'Média de blocos/ano · modelo',
        value: blocksYear == null ? null : tinyPct(blocksYear),
        unit: blocksYear == null ? undefined : 'blocos/ano',
        note: 'média de longo prazo com 144 blocos/dia · não é previsão',
      },
    );
  } else if (mode === 'rental') {
    btcDay = num(p.net_btc_per_day_rental);
    fiatDay = p.fiat_per_day_rental;
    fiatMonth = p.fiat_per_month_rental;
    threshold = usdTh('threshold', 'Limiar do aluguel · modelo', num(p.break_even_rental_usd_per_th_day), 'preço de aluguel em que receita modelada e custo se igualam');
  } else if (mode === 'lender') {
    btcDay = num(p.lender_net_btc_per_day);
    fiatDay = p.lender_fiat_per_day;
    fiatMonth = p.lender_fiat_per_month;
    threshold = usdTh('threshold', 'Limiar do arrendamento · modelo', num(p.lender_breakeven_usd_per_th_day), 'taxa em que arrendar e minerar se igualam');
    const usdDay = (key: string, label: string, v: unknown, note: string): Item => {
      const n = num(v);
      return { key, label, value: n == null ? null : signed(n, 2), unit: n == null ? undefined : 'USD/dia', note };
    };
    const rec = str(p.lender_recommendation);
    const REC: Record<string, string> = { lease: 'ARRENDAR > MINERAR', mine: 'MINERAR > ARRENDAR', equal: 'EMPATE' };
    extra.push(
      usdTh('market', 'Preço de mercado', num(p.lender_market_rate_usd_per_th_day), 'mercado de hashrate (último valor lido)'),
      usdDay('lease-net', 'Arrendar · líquido · modelo', p.lender_net_usd_per_day, 'cenário de entradas constantes'),
      usdDay('mine-net', 'Minerar · líquido · modelo', p.lender_mine_net_usd_per_day, 'cenário de entradas constantes'),
      usdDay('vs', 'Arrendar − minerar · modelo', p.lender_vs_mining_usd_per_day, 'diferença entre os dois cenários'),
      { key: 'rec', label: 'Comparação do modelo', value: REC[rec] ?? null, note: REC[rec] ? 'não é recomendação de investimento' : 'faltam dados para comparar' },
    );
  } else {
    btcDay = num(p.net_btc_per_day_pool);
    fiatDay = p.fiat_per_day_pool;
    fiatMonth = p.fiat_per_month_pool;
    threshold = usdTh('threshold', 'Limiar · modelo', num(p.breakeven_cost_per_th_day), 'custo por TH·dia em que receita modelada e custo se igualam');
  }

  const day = fiatOf(fiatDay, cur);
  const month = fiatOf(fiatMonth, cur);
  const shareN = num(p.share_of_network_pct, 0);
  const poolFee = num(p.pool_fee_pct, 0);
  const orphan = num(p.orphan_pct, 0);
  return {
    ...base,
    currency: cur,
    cost,
    share: shareN && shareN > 0 ? tinyPct(shareN) : null,
    feeInfo:
      poolFee == null && orphan == null
        ? null
        : `taxa da pool ${poolFee == null ? '—' : formatNumber(poolFee, 2)} % · órfãos ${orphan == null ? '—' : formatNumber(orphan, 2)} %`,
    items: [
      {
        key: 'btc-day',
        label: 'BTC/dia · modelo',
        value: btcDay == null ? null : signed(btcDay, 8),
        unit: btcDay == null ? undefined : 'BTC/dia',
        note: 'cenário de entradas constantes · não é pagamento da pool',
      },
      {
        key: 'fiat-day',
        label: `${cur}/dia · modelo`,
        value: day == null ? null : signed(day, 2),
        unit: day == null ? undefined : `${cur}/dia`,
        note: 'conversão pelo último câmbio disponível',
      },
      {
        key: 'fiat-week',
        label: `${cur}/7 dias · modelo`,
        value: day == null ? null : signed(day * 7, 2),
        unit: day == null ? undefined : cur,
        note: 'cenário diário × 7',
      },
      {
        key: 'fiat-month',
        label: `${cur}/30 dias · modelo`,
        value: month == null ? null : signed(month, 2),
        unit: month == null ? undefined : cur,
        note: 'pressupõe hashrate, dificuldade, preço, taxas e custos constantes',
      },
      threshold,
    ],
    extra,
    fiatRow: ['USD', 'BRL', 'EUR', 'GBP'].map((c): Item => {
      const v = fiatOf(fiatDay, c);
      return { key: `row-${c}`, label: `${c}/dia · modelo`, value: v == null ? null : signed(v, 2), unit: v == null ? undefined : c };
    }),
  };
}

// ── participação ─────────────────────────────────────────────────────────
export interface Gauge {
  key: string;
  label: string;
  pct: number | null;
  text: string | null;
  note: string;
}

export function buildParticipacao(snap: Snapshot): { scoped: boolean; gauges: Gauge[]; empty: string | null } {
  if (scopedOut(snap, 'network_share_gauge')) return { scoped: true, gauges: [], empty: null };
  const r = raw(snap);
  const g = obj(r.network_share_gauge);
  const luck = obj(r.luck_estimate);
  const w = num(g.worker_pct, 0);
  const p = num(g.pool_pct, 0);
  const wp = num(g.worker_share_of_pool_pct, 0);
  // Só round_progress_pct: o legado caía para pool_luck_pct, outra métrica.
  const round = num(luck.round_progress_pct, 0);
  const gauges: Gauge[] = [
    { key: 'worker', label: 'Worker / rede', pct: w, text: tinyPct(w), note: 'fração do hashrate total do Bitcoin' },
    { key: 'pool', label: 'Pool / rede', pct: p, text: p == null ? null : formatNumber(p, 4), note: 'fração do hashrate total do Bitcoin' },
    { key: 'worker-pool', label: 'Worker / pool', pct: wp, text: wp == null ? null : formatNumber(wp, 4), note: 'fração do hashrate da pool' },
    {
      key: 'round',
      label: 'Trabalho da rodada / modelo',
      pct: round,
      text: round == null ? null : formatNumber(round, 1),
      note: 'observado vs modelo desde o último bloco · não é chance futura',
    },
  ];
  return {
    scoped: false,
    gauges,
    empty: g.has_data === true ? null : 'Sem dados de participação: falta hashrate do worker ou da rede.',
  };
}

// ── marcos ───────────────────────────────────────────────────────────────
export interface Marco {
  tier: 'BRONZE' | 'PRATA' | 'OURO' | string;
  tone: 'bronze' | 'silver' | 'gold' | 'other';
  label: string;
}

const TIER: Record<string, [string, Marco['tone']]> = {
  BRONZE: ['BRONZE', 'bronze'],
  SILVER: ['PRATA', 'silver'],
  GOLD: ['OURO', 'gold'],
};
const UNIT_PT: Record<string, string> = { day: 'dia', days: 'dias' };

/** Rótulos de poll_compute.build_milestones / polling.py em pt-BR; o resto passa cru. */
export function marcoLabel(label: string): string {
  let m = label.match(/^([\d,.]+) shares this session$/);
  if (m) return `${m[1].replace(/,/g, '.')} shares nesta sessão`;
  m = label.match(/^best diff ≥ (.+)$/);
  if (m) return `melhor share ≥ ${m[1]}`;
  m = label.match(/^uptime ≥ (\d+) (days?)$/);
  if (m) return `tempo online ≥ ${m[1]} ${UNIT_PT[m[2]]}`;
  m = label.match(/^(\d+) blocks? mined$/);
  if (m) return `${m[1]} bloco${m[1] === '1' ? '' : 's'} minerado${m[1] === '1' ? '' : 's'}`;
  m = label.match(/^(\d+) blocks confirmed on-chain$/);
  if (m) return `${m[1]} blocos confirmados na cadeia`;
  m = label.match(/^total work: (.+)$/);
  if (m) return `trabalho total: ${m[1]}`;
  m = label.match(/^top (\d+) on leaderboard$/);
  if (m) return `top ${m[1]} no ranking`;
  m = label.match(/^best diff: (.+)$/);
  if (m) return `melhor share: ${m[1]}`;
  m = label.match(/^(\d+) (hour|days?) uptime$/);
  if (m) return `${m[1]} ${m[2] === 'hour' ? 'hora' : m[1] === '1' ? 'dia' : 'dias'} online`;
  m = label.match(/^(\d+) high-diff events?$/);
  if (m) return `${m[1]} evento${m[1] === '1' ? '' : 's'} de alta dificuldade`;
  return label;
}

export function buildMarcos(snap: Snapshot): { scoped: boolean; marcos: Marco[] | null } {
  if (scopedOut(snap, 'milestones')) return { scoped: true, marcos: null };
  const list = raw(snap).milestones;
  if (!Array.isArray(list)) return { scoped: false, marcos: null };
  return {
    scoped: false,
    marcos: list.filter(isObj).map((m) => {
      const t = TIER[str(m.tier).toUpperCase()];
      return { tier: t ? t[0] : str(m.tier) || '—', tone: t ? t[1] : 'other', label: marcoLabel(str(m.label)) };
    }),
  };
}

// ── ranking ──────────────────────────────────────────────────────────────
export interface RankRow {
  pos: number;
  address: string;
  fullAddress: string;
  diffRank: string | null;
  loyalty: string | null;
  score: string | null;
  blocks: string | null;
}

const cell = (...vals: unknown[]): string | null => {
  for (const v of vals) {
    const s = str(v);
    if (s) return s;
  }
  return null;
};

export function rankRows(list: unknown[], startPos = 1): RankRow[] {
  return list.filter(isObj).map((r, i) => {
    const blocks = num(r.total_blocks ?? r.blocks, 0);
    return {
      pos: startPos + i,
      address: shortAddr(r.address) || '—',
      fullAddress: str(r.address),
      diffRank: cell(r.diff_rank, r.diffRank),
      loyalty: cell(r.loyalty_rank, r.loyalty),
      score: cell(r.combined_score, r.score),
      blocks: blocks == null ? null : groupDigits(blocks),
    };
  });
}

export function buildRanking(snap: Snapshot): { scoped: boolean; rows: RankRow[] | null; total: number | null } {
  if (scopedOut(snap, 'leaderboard_table_top_30')) return { scoped: true, rows: null, total: null };
  const r = raw(snap);
  const list = r.leaderboard_table_top_30;
  if (!Array.isArray(list)) return { scoped: false, rows: null, total: null };
  const rows = rankRows(list);
  const total = num(r.leaderboard_total, 0);
  return { scoped: false, rows, total: total == null ? rows.length : Math.max(total, rows.length) };
}
