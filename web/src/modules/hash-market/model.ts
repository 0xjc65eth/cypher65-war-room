// Hash Market (somente leitura). Origem no legado:
// templates/dashboard.html (#market-panel, #decision-matrix-panel),
// static/src/45-market.js (renderMarket, renderMarketGrid,
// buildMarketTrendDatasets, loadMarketTrend) e static/src/41-automations.js
// (renderDecisionMatrix).
// Fontes: /api/snapshot market_data (services/snapshot_enrichment.py; a visão
// institucional vem de services/hashrate_market.py compute_institutional_view),
// profitability.economic_scenarios / decision_matrix (helpers.py
// build_economic_scenario_matrix / build_decision_matrix, só do operador) e
// /api/market/trend (app.py api_market_trend, público).
// Cenários modelados de entradas constantes: nunca lucro, ROI ou prazo
// prometidos. Links de afiliado e compras não vêm para a v3.
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { formatNumber, toFiniteNumber } from '../../ui/format';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const positive = (v: unknown): number | null => {
  const n = toFiniteNumber(v);
  return n != null && n > 0 ? n : null;
};
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export const VENUE_STALE_SEC = 600; // legado: cotação velha após 10 min (venueFreshness)
export const VENUE_RENDER_CAP = 50; // legado: MKT_RENDER_CAP

/* ───────────────────────── estados ───────────────────────── */

export type GateKind = 'ok' | 'loading' | 'auth' | 'error' | 'tenant' | 'empty';
export interface Gate {
  kind: GateKind;
  text: string;
}

export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export function snapshotGate(snap: Snapshot | undefined, error: unknown): Gate | null {
  if (snap) return null;
  if (isAuthError(error)) return { kind: 'auth', text: 'SEM AUTORIZAÇÃO · entre no painel com sua conta.' };
  if (error) return { kind: 'error', text: 'Snapshot indisponível: nenhum valor exibido até a próxima leitura.' };
  return { kind: 'loading', text: 'Carregando snapshot…' };
}

/* ───────────────────────── tradução ───────────────────────── */

const REGIME_PT: Record<string, { label: string; tone: string }> = {
  Tight: { label: 'ESTREITO', tone: 'healthy' },
  Normal: { label: 'NORMAL', tone: 'neutral' },
  Wide: { label: 'LARGO', tone: 'warning' },
  Dislocated: { label: 'DESLOCADO', tone: 'critical' },
  'No Data': { label: 'SEM DADOS', tone: 'neutral' },
};

const STATUS_PT: Record<string, string> = {
  AVAILABLE: 'DISPONÍVEL',
  PARTIAL: 'PARCIAL',
  'NO DATA': 'SEM DADOS',
  STALE: 'DESATUALIZADO',
};

const TIER_PT: Record<number, string> = {
  1: 'Nível 1 · institucional',
  2: 'Nível 2 · estabelecido',
  3: 'Nível 3 · especializado',
  4: 'Nível 4 · experimental',
};

/** Recomendação do backend (inglês, em tom de conselho) -> leitura neutra do modelo. */
export function venueReading(rec: unknown): string {
  const r = String(rec ?? '');
  if (r.startsWith('Avoid') && r.includes('modeled')) return 'Cotação modelada, não executável';
  if (r.startsWith('Avoid')) return 'Contraparte com ressalvas';
  if (r.startsWith('Liquidity constrained')) return 'Liquidez restrita (> 20 % acima do melhor)';
  if (r.startsWith('Preferred')) return 'Nível 1 e até 2 % do melhor preço';
  if (r.startsWith('Acceptable for tactical')) return 'Até 5 % do melhor preço';
  if (r.startsWith('Acceptable risk')) return 'Acima de 5 % do melhor preço';
  return r || '—';
}

/** Notas da fonte (inglês) -> pt-BR descritivo; desconhecida passa como está. */
export function noteText(note: unknown): string {
  const n = String(note ?? '');
  let m: RegExpMatchArray | null;
  if (n.startsWith('Low aggregate liquidity')) return 'Liquidez agregada baixa: volumes acima de 5 PH podem exigir dividir entre venues.';
  if ((m = n.match(/^Market regime is (\w+)/))) return `Regime de mercado ${REGIME_PT[m[1]]?.label.toLowerCase() ?? m[1]}: spreads elevados.`;
  if ((m = n.match(/^(.+?) has the deepest visible liquidity \(([\d.]+) PH\/s\)/)))
    return `${m[1]} tem a maior liquidez visível (${formatNumber(Number(m[2]), 1)} PH/s).`;
  if ((m = n.match(/^Best rental is (\d+)% CHEAPER/)))
    return `O melhor aluguel custa ${m[1]} % menos que o custo modelado de minerar em hardware próprio (comparação de modelo).`;
  if ((m = n.match(/^Best rental costs (\d+)% MORE/)))
    return `O melhor aluguel custa ${m[1]} % mais que o custo modelado de minerar em hardware próprio (comparação de modelo).`;
  if ((m = n.match(/^(.+?): Tier (\d) counterparty/)))
    return `${m[1]}: contraparte de nível ${m[2]}; confira o histórico de pagamento no provedor.`;
  return n;
}

/* ───────────────────────── formatação ───────────────────────── */

const btc = (v: number | null, digits = 8) => (v == null ? null : `${formatNumber(v, digits)} BTC`);
const usd = (v: number | null, digits = 2) => (v == null ? null : `US$ ${formatNumber(v, digits)}`);
const signed = (v: number | null, digits = 1) => (v == null ? null : `${v >= 0 ? '+' : ''}${formatNumber(v, digits)} %`);

/* ───────────────────────── Mercado ───────────────────────── */

export interface Card {
  key: string;
  label: string;
  value: string | null;
  detail: string;
}

export interface VenueRow {
  key: string;
  venue: string;
  estimated: boolean;
  fetchedAt: number | null;
  btcPh: string | null;
  usdTh: string | null;
  satsThH: string | null;
  vsBest: string | null;
  vsVwap: string | null;
  available: string | null;
  ratio: string | null;
  net: string | null;
  cost: string | null;
  tier: string;
  reading: string;
}

export interface MarketModel {
  empty: string | null;
  regime: { label: string; tone: string };
  badges: { best: string | null; count: number };
  health: string;
  rankings: string;
  cacheAge: string;
  updatedAt: number | null;
  cached: boolean;
  cards: Card[];
  rentVsOwn: string | null;
  venues: VenueRow[];
  total: number;
  capped: boolean;
  notes: string[];
}

export function buildMarket(snap: Snapshot): MarketModel {
  const md = obj((snap as unknown as Obj).market_data);
  const inst = obj(md.institutional);
  const s = obj(inst.snapshot);
  const intel = obj(inst.market_intelligence);
  const ranks = obj(intel.rankings);
  const btcUsd = positive(s.btc_usd) ?? positive(snap.btc_price?.usd);
  const venuesRaw = Array.isArray(inst.venues) ? inst.venues.filter(isObj) : [];
  const regimeKey = text(inst.regime) ?? 'No Data';
  const best = positive(s.best_price_sats_th_day);

  const rvo = obj(s.rent_vs_own);
  const ratio = toFiniteNumber(rvo.ratio);
  const rentVsOwn =
    ratio == null
      ? null
      : rvo.cheaper_than_own === true
        ? `aluguel ${formatNumber(toFiniteNumber(rvo.discount_pct) ?? 0, 0)} % abaixo do próprio`
        : `aluguel ${formatNumber(toFiniteNumber(rvo.premium_pct) ?? 0, 0)} % acima do próprio`;
  const rentUsd = positive(rvo.rental_usd_th_day);
  const ownUsd = positive(rvo.own_cost_usd_th_day);

  const rows = venuesRaw.map((v, i): VenueRow => {
    const priceBtcPh = toFiniteNumber(v.price_btc_ph_day, 0);
    const sats = toFiniteNumber(v.price_sats_th_day, 0);
    const usdTh = priceBtcPh != null && btcUsd ? (priceBtcPh / 1000) * btcUsd : null;
    const tierN = toFiniteNumber(v.risk_tier);
    return {
      key: `${String(v.venue ?? 'venue')}-${i}`,
      venue: text(v.venue) ?? '—',
      estimated: v.estimated === true,
      fetchedAt: positive(v.fetched_at),
      btcPh: priceBtcPh == null ? null : formatNumber(priceBtcPh, 6),
      usdTh: usdTh == null ? null : usd(usdTh, 4),
      satsThH: sats == null ? null : formatNumber(sats / 24, 2),
      vsBest: signed(toFiniteNumber(v.spread_vs_best_pct)),
      vsVwap: signed(toFiniteNumber(v.spread_vs_vwap_pct)),
      available: toFiniteNumber(v.available_ph, 0) == null ? null : `${formatNumber(toFiniteNumber(v.available_ph)!, 1)} PH/s`,
      ratio: signed(toFiniteNumber(v.roi_pct)),
      net: btc(toFiniteNumber(v.expected_value_btc)),
      cost: btc(toFiniteNumber(v.estimated_cost_btc, 0)),
      tier: tierN != null && TIER_PT[tierN] ? TIER_PT[tierN] : 'nível desconhecido',
      reading: venueReading(v.recommendation),
    };
  });

  const cacheAgeSec = toFiniteNumber(intel.cache_age_seconds, 0);
  const label = (v: unknown) => (text(v) ? String(v).toUpperCase() : 'SEM DADOS');
  const statusKey = text(intel.status) ?? 'NO DATA';

  return {
    empty: rows.length ? null : md.loading === true ? 'Mercado ainda não consultado pelo servidor: nenhuma cotação.' : 'Sem cotações de mercado: nenhum provedor respondeu ou as chaves de API não estão configuradas.',
    regime: REGIME_PT[regimeKey] ?? { label: regimeKey.toUpperCase(), tone: 'neutral' },
    badges: { best: best == null ? null : `${formatNumber(best, 1)} sat/TH/d`, count: toFiniteNumber(s.offer_count, 0) ?? rows.length },
    health: `${STATUS_PT[statusKey] ?? statusKey} · ${toFiniteNumber(intel.available_provider_count, 0) ?? 0}/${toFiniteNumber(intel.total_provider_count, 0) ?? '—'} provedores`,
    rankings: `mais barato ${label(ranks.cheapest)} · maior score ${label(ranks.best_score)} · mais recente ${label(ranks.freshest)} · maior capacidade ${label(ranks.most_capacity)}`,
    cacheAge:
      cacheAgeSec == null
        ? 'idade do cache desconhecida'
        : `cache de ${formatNumber(Math.floor(cacheAgeSec / 60), 0)} min${text(intel.cache_age_source) ? ` · ${String(intel.cache_age_source).toUpperCase()}` : ''}`,
    updatedAt: positive(md.updated_at),
    cached: md.cached === true,
    rentVsOwn,
    cards: [
      {
        key: 'best',
        label: 'Melhor execução',
        value: best == null ? null : `${formatNumber(best, 1)} sat/TH/d`,
        detail: text(s.best_venue) ? String(s.best_venue).toUpperCase() : 'sem venue',
      },
      { key: 'spread', label: 'Spread vs 2º', value: signed(toFiniteNumber(s.spread_vs_second_pct)), detail: 'melhor vs segunda cotação' },
      {
        key: 'liquidity',
        label: 'Liquidez visível',
        value: toFiniteNumber(s.total_liquidity_eh, 0) == null ? null : `${formatNumber(toFiniteNumber(s.total_liquidity_eh)!, 3)} EH/s`,
        detail: 'soma das ofertas listadas',
      },
      {
        key: 'vwap',
        label: 'VWAP 4 h',
        value: positive(s.vwap_4h_btc_ph_day) == null ? null : `${formatNumber(positive(s.vwap_4h_btc_ph_day)!, 6)} BTC/PH/d`,
        detail: 'média ponderada pela liquidez',
      },
      { key: 'btcusd', label: 'BTC/USD', value: usd(btcUsd), detail: 'cotação usada na conversão' },
      {
        key: 'rvo',
        label: 'Aluguel vs próprio',
        value: rentVsOwn,
        detail:
          rentUsd && ownUsd
            ? `melhor aluguel US$ ${formatNumber(rentUsd, 4)}/TH/d vs custo próprio modelado US$ ${formatNumber(ownUsd, 4)}/TH/d`
            : 'sem BTC/USD ou sem custo próprio modelado',
      },
    ],
    venues: rows.slice(0, VENUE_RENDER_CAP),
    total: rows.length,
    capped: rows.length > VENUE_RENDER_CAP,
    notes: (Array.isArray(inst.notes) ? inst.notes : []).map(noteText).filter(Boolean),
  };
}

/* ───────────────────────── /api/market/trend ───────────────────────── */

export interface TrendResponse {
  success?: boolean;
  providers?: Record<string, unknown>;
  updated_at?: number | null;
}

export interface TrendSeries {
  provider: string;
  ts: number[];
  sats: (number | null)[];
}

export type TrendResult = { kind: 'ok'; series: TrendSeries[] } | { kind: 'empty' } | { kind: 'invalid' };

/** Mesmas regras de buildMarketTrendDatasets: ts finito > 0, preço finito >= 0; BTC/TH/d -> sats/TH/d. */
export function buildTrend(data: TrendResponse | undefined): TrendResult {
  const providers = data?.providers;
  if (!isObj(providers) || Object.values(providers).some((p) => !Array.isArray(p))) return { kind: 'invalid' };
  const series: TrendSeries[] = [];
  let supplied = false;
  for (const [name, points] of Object.entries(providers)) {
    const pts = (points as unknown[]).filter(isObj);
    if ((points as unknown[]).length) supplied = true;
    const rows = pts
      .map((p) => ({ t: positive(p.ts), v: toFiniteNumber(p.price_btc_per_th_day, 0) }))
      .filter((p): p is { t: number; v: number } => p.t != null && p.v != null && Number.isFinite(p.v * 1e8))
      .sort((a, b) => a.t - b.t);
    if (rows.length) series.push({ provider: name, ts: rows.map((r) => r.t), sats: rows.map((r) => r.v * 1e8) });
  }
  if (series.length) return { kind: 'ok', series };
  return supplied ? { kind: 'invalid' } : { kind: 'empty' };
}

/* ───────────────────────── Matriz de decisão ───────────────────────── */

const CELL_PT: Record<string, string> = {
  'NOT CONFIGURED': 'NÃO CONFIGURADO',
  UNKNOWN: 'DESCONHECIDO',
  'N/A': 'NÃO SE APLICA',
};

export interface Cell {
  value: string;
  available: boolean;
}

function cell(raw: unknown, fmt: (n: number) => string): Cell {
  const c = obj(raw);
  const n = toFiniteNumber(c.value);
  if (n == null) {
    const st = text(c.status) ?? 'UNKNOWN';
    return { value: CELL_PT[st] ?? (st === 'AVAILABLE' ? 'DESCONHECIDO' : st), available: false };
  }
  return { value: fmt(n), available: true };
}

const usdDay = (n: number) => `US$ ${formatNumber(n, 2)}/dia`;
const btcDay = (n: number) => `${formatNumber(n, 8)} BTC/dia`;
const pctDay = (n: number) => `${formatNumber(n, n < 1 ? 4 : 1)} %`;

export interface Strategy {
  key: string;
  label: string;
  primary: Cell;
  primaryLabel: string;
  cost: Cell;
  extra: { label: string; cell: Cell }[];
}

export interface MatrixModel {
  gate: Gate | null;
  horizon: string;
  best: string | null;
  recommendation: string;
  breakeven: string | null;
  strategies: Strategy[];
}

const STRATEGY_PT: Record<string, string> = { POOL: 'Pool', SOLO: 'Solo', RENTAL: 'Aluguel', LEASE: 'Arrendamento', pool: 'Pool', lease: 'Arrendamento' };

function recommendationText(best: string | null, expDays: number | null): string {
  if (best) return `${STRATEGY_PT[best] ?? best} tem o maior líquido modelado em US$/dia entre os cenários comparáveis configurados. O EV do solo é contexto, não um ranking de pagamento. Resultados reais variam.`;
  let t = 'Nenhum cenário configurado tem dados suficientes para uma comparação econômica.';
  if (expDays != null) t += ` Média do modelo solo: ${formatNumber(expDays, 1)} dias; não é prazo nem pagamento garantido.`;
  return t;
}

export function buildMatrix(snap: Snapshot): MatrixModel {
  const raw = snap as unknown as Obj;
  const p = raw.profitability;
  if (!isObj(p)) {
    const tenant = raw.tenant_scope || raw.data_scope;
    return {
      gate: tenant
        ? { kind: 'tenant', text: 'Dado do operador: os cenários usam a carteira e o custo da instância e não são enviados para esta conta.' }
        : { kind: 'empty', text: 'Cenários econômicos ainda não calculados pelo servidor (sem rentabilidade no snapshot).' },
      horizon: 'DADOS DE CENÁRIO DESCONHECIDOS',
      best: null,
      recommendation: '',
      breakeven: null,
      strategies: [],
    };
  }
  const matrix = isObj(p.economic_scenarios) ? p.economic_scenarios : null;
  const dm = obj(p.decision_matrix);
  const rows = obj(dm.rows);
  const be = positive(dm.breakeven_cost_per_th_day);
  const breakeven = be == null ? null : `custo de equilíbrio do modelo US$ ${formatNumber(be, 4)}/TH·dia`;

  if (matrix) {
    const sc = obj(matrix.scenarios);
    const s = (name: string) => obj(sc[name]);
    const best = typeof matrix.best_option === 'string' && ['POOL', 'RENTAL', 'LEASE'].includes(matrix.best_option) ? matrix.best_option : null;
    const strategy = (key: string): Strategy => ({
      key,
      label: STRATEGY_PT[key],
      primaryLabel: 'líquido modelado',
      primary: cell(s(key).modeled_net_usd_per_day, usdDay),
      cost: cell(s(key).direct_cost_usd_per_day, usdDay),
      extra: [],
    });
    const solo: Strategy = {
      key: 'SOLO',
      label: 'Solo',
      primaryLabel: 'EV modelado',
      primary: cell(s('SOLO').modeled_ev_btc_per_day, btcDay),
      cost: cell(s('SOLO').direct_cost_usd_per_day, usdDay),
      extra: [
        { label: 'líquido modelado', cell: cell(s('SOLO').modeled_net_usd_per_day, usdDay) },
        { label: 'P(bloco em 24 h) modelada', cell: cell(s('SOLO').p_block_selected_window_pct, pctDay) },
      ],
    };
    return {
      gate: null,
      horizon: `MODELADO · horizonte ${text(matrix.horizon) ?? 'desconhecido'}`,
      best,
      recommendation: recommendationText(best, null),
      breakeven,
      strategies: [strategy('POOL'), solo, strategy('LEASE'), strategy('RENTAL')],
    };
  }

  // Payload antigo (só decision_matrix): pool e arrendamento comparáveis; solo é média de modelo.
  const pool = toFiniteNumber(obj(rows.pool).net_usd_per_day);
  const lease = toFiniteNumber(obj(rows.lease).net_usd_per_day);
  const expDays = toFiniteNumber(obj(rows.solo).expected_time_days, 0);
  const best = pool != null && lease != null && (dm.best_option === 'pool' || dm.best_option === 'lease') ? String(dm.best_option) : null;
  const unknown: Cell = { value: 'DESCONHECIDO', available: false };
  const opt = (v: number | null): Cell => (v == null ? unknown : { value: usdDay(v), available: true });
  return {
    gate: null,
    horizon: 'MODELADO · formato antigo do servidor',
    best: best ? best.toUpperCase() : null,
    recommendation: recommendationText(best, expDays),
    breakeven,
    strategies: [
      { key: 'POOL', label: 'Pool', primaryLabel: 'líquido modelado', primary: opt(pool), cost: unknown, extra: [] },
      {
        key: 'SOLO',
        label: 'Solo',
        primaryLabel: 'média do modelo',
        primary: expDays == null ? unknown : { value: `${formatNumber(expDays, 1)} dias`, available: true },
        cost: unknown,
        extra: [],
      },
      { key: 'LEASE', label: 'Arrendamento', primaryLabel: 'líquido modelado', primary: opt(lease), cost: unknown, extra: [] },
    ],
  };
}
