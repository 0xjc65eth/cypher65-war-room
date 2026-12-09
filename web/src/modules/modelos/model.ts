// Modelos de probabilidade (somente leitura). Origem no legado:
// templates/dashboard.html (#block-hunt-panel, #proximity-panel,
// #chart-cumulative-p-panel, #chart-share-dist-panel, #session-evidence-panel,
// #solo-stats-panel) e static/src/42-probability.js (renderBlockHunt,
// simulateDifficultyShift, renderProximity, renderLiveCalc,
// renderSessionEvidence, renderSoloStats) + static/src/39b-dashboard.js
// (loadChartData para cum_p e share_dist).
// Fontes: /api/snapshot (network, worker, proximity, block_hunt; ver
// services/proximity.py compute_proximity e services/snapshot_enrichment.py
// _compute_block_hunt) e /api/chart-data?chart=cum_p|share_dist (app.py
// api_chart_data). Modelo estatístico: nunca prazo, progresso ou promessa.
// O backend devolve 0.0 onde quer dizer "desconhecido"
// (chance_per_share_pct, worker_hashrate_ths): aqui isso vira null.
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { formatDifficulty, formatHashrate, formatNumber, toFiniteNumber, toUnixSeconds } from '../../ui/format';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const positive = (v: unknown): number | null => {
  const n = toFiniteNumber(v);
  return n != null && n > 0 ? n : null;
};

/* ───────────────────────── formatação ───────────────────────── */

const DIFF_MULT: Record<string, number> = { '': 1, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18 };

/** Dificuldade como número: aceita 4.5e9 ou o texto "4.5G" do pool. Inválida/<=0 -> null. */
export function parseDifficulty(raw: unknown): number | null {
  if (typeof raw === 'number') return positive(raw);
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^([\d.,]+)\s*([a-zA-Z]?)$/);
  if (!m) return null;
  const mult = DIFF_MULT[m[2].toUpperCase()];
  if (mult === undefined) return null;
  return positive(Number.parseFloat(m[1].replace(',', '.')) * mult);
}

/** Dificuldade exibida (mesma regra de fmt.diff do legado). */
export function diffText(n: number | null): string | null {
  const f = formatDifficulty(n);
  return f ? `${f.value}${f.unit ? ` ${f.unit}` : ''}` : null;
}

/** Fração (0..1) -> "%" em pt-BR; valores minúsculos em notação científica. */
export function pctText(fraction: number | null, digits = 4): string | null {
  if (fraction == null || !Number.isFinite(fraction) || fraction < 0) return null;
  const pct = fraction * 100;
  if (pct === 0) return '0 %';
  // Abaixo de 0,01 % casas fixas apagariam o valor: 3 algarismos significativos.
  if (pct < 0.01) return `${pct.toExponential(2).replace('.', ',').replace('e-', 'e−')} %`;
  return `${formatNumber(pct, digits)} %`;
}

/** Segundos -> duração legível em pt-BR (média de modelo, nunca contagem regressiva). */
export function durationText(sec: number | null): string | null {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return null;
  const year = 365 * 86400;
  if (sec >= year) {
    const y = sec / year;
    return `${y >= 100 ? formatNumber(Math.round(y), 0) : formatNumber(y, 1)} anos`;
  }
  if (sec >= 86400) return `${formatNumber(sec / 86400, 1)} dias`;
  if (sec >= 3600) return `${formatNumber(sec / 3600, 1)} h`;
  if (sec >= 60) return `${formatNumber(sec / 60, 1)} min`;
  return `${formatNumber(sec, 0)} s`;
}

const hashText = (hs: number | null) => {
  const f = formatHashrate(hs);
  return f ? `${f.value} ${f.unit}` : null;
};

/* ───────────────────────── escopo / estados ───────────────────────── */

export type GateKind = 'ok' | 'loading' | 'auth' | 'error' | 'tenant';
export interface Gate {
  kind: GateKind;
  text: string;
}

export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

/**
 * Pode a seção usar o snapshot? Contas nomeadas recebem só as chaves públicas
 * (routes/dashboard_routes.py PUBLIC_SNAPSHOT_KEYS): proximity e block_hunt
 * são do operador e não vêm.
 */
export function snapshotGate(snap: Snapshot | undefined, error: unknown, key: string): Gate {
  if (!snap) {
    if (isAuthError(error)) return { kind: 'auth', text: 'SEM AUTORIZAÇÃO · entre no painel com sua conta.' };
    if (error) return { kind: 'error', text: 'Snapshot indisponível: nenhum valor exibido até a próxima leitura.' };
    return { kind: 'loading', text: 'Carregando snapshot…' };
  }
  const raw = snap as Snapshot & Obj;
  if ((raw.tenant_scope || raw.data_scope) && raw[key] == null) {
    return {
      kind: 'tenant',
      text: 'Dado do operador: o modelo usa o worker e as shares da instância e não é enviado para esta conta.',
    };
  }
  return { kind: 'ok', text: '' };
}

/* ───────────────────────── premissas ───────────────────────── */

const ASSUMPTION_PT: Record<string, string> = {
  'constant hashrate': 'hashrate constante na janela',
  'constant network difficulty': 'dificuldade da rede constante na janela',
  'independent hashes': 'hashes independentes',
};
const DEFAULT_ASSUMPTIONS = ['hashes independentes', 'hashrate constante na janela', 'dificuldade da rede constante na janela'];

export interface Assumptions {
  list: string[];
  hashrate: string | null;
  difficulty: string | null;
  window: string;
}

export function assumptionsOf(snap: Snapshot | undefined): Assumptions {
  const prox = obj((snap as unknown as Obj | undefined)?.proximity);
  const ctx = obj(prox.model_context);
  const raw = Array.isArray(ctx.assumptions) ? ctx.assumptions.map(String) : [];
  const list = raw.length ? raw.map((a) => ASSUMPTION_PT[a] ?? a) : DEFAULT_ASSUMPTIONS;
  const worker = obj((snap as unknown as Obj | undefined)?.worker);
  const hr = positive(worker.hashrate) ?? (positive(prox.worker_hashrate_ths) != null ? positive(prox.worker_hashrate_ths)! * 1e12 : null);
  const netDiff = positive(snap?.network?.difficulty) ?? positive(prox.network_difficulty_raw);
  return {
    list,
    hashrate: hashText(hr),
    difficulty: diffText(netDiff),
    window: 'histórico retido da conta (melhor share) · sessão retida (shares) · tendência em 1 h',
  };
}

/* ───────────────────────── Modelo de bloco ───────────────────────── */

export interface Card {
  key: string;
  label: string;
  value: string | null;
  detail: string;
}

export interface BlockBase {
  netDiff: number | null;
  bestDiff: number | null;
  pBlock: number | null;
  expectedTime: number | null;
  cumulativeP: number | null;
  shares: number | null;
}

export interface BlockModel {
  base: BlockBase;
  cards: Card[];
  insufficient: string | null;
}

function insufficientReason(prox: Obj): string | null {
  if (prox.insufficient_data !== true) return null;
  const miss = Array.isArray(prox.missing_inputs) ? prox.missing_inputs.map(String) : [];
  return miss.length ? `Entradas ausentes no backend: ${miss.join(', ')}.` : 'Entradas insuficientes no backend.';
}

export function buildBlockModel(snap: Snapshot): BlockModel {
  const s = snap as Snapshot & Obj;
  const prox = obj(s.proximity);
  const bh = obj(s.block_hunt);
  const worker = obj(s.worker);
  const totals = obj(obj(prox.live_calc).session_totals);

  const netDiff = positive(snap.network?.difficulty) ?? positive(bh.network_difficulty);
  const bestDiff = parseDifficulty(worker.bestDifficulty) ?? positive(bh.best_difficulty);
  const ratio = positive(bh.best_share_target_ratio) ?? (bestDiff && netDiff ? bestDiff / netDiff : null);
  // 0.0 = "sem entrada" no backend (chance_per_share_pct), nunca probabilidade zero.
  const pBlock = positive(bh.modeled_share_probability) ?? positive(prox.chance_per_share_pct);
  const expectedTime = positive(bh.expected_time_seconds) ?? positive(prox.expected_time_seconds) ?? positive(prox.expected_time_secs);
  const shares = positive(totals.shares_so_far);
  let cumulativeP = toFiniteNumber(bh.cumulative_p_block, 0, 1);
  if (cumulativeP == null && shares && pBlock) cumulativeP = 1 - Math.pow(1 - pBlock, shares);
  const perYear = expectedTime ? (365 * 86400) / expectedTime : null;
  const by = typeof bh.best_diff_worker === 'string' && bh.best_diff_worker ? `por ${bh.best_diff_worker}` : 'maior share retido';

  return {
    base: { netDiff, bestDiff, pBlock, expectedTime, cumulativeP, shares },
    insufficient: insufficientReason(prox),
    cards: [
      { key: 'net', label: 'Dificuldade da rede', value: diffText(netDiff), detail: netDiff ? 'alvo atual' : 'dificuldade ausente no snapshot' },
      { key: 'best', label: 'Seu melhor share', value: diffText(bestDiff), detail: bestDiff ? by : 'sem melhor share do pool' },
      {
        key: 'ratio',
        label: 'Melhor share / alvo',
        value: pctText(ratio, 3),
        detail: 'razão histórica · não é progresso',
      },
      {
        key: 'pblock',
        label: 'Taxa de bloco modelada por share enviado',
        value: pctText(pBlock),
        detail: pBlock ? 'modelo da sessão · próximo hash independente' : 'sem share médio ou dificuldade válidos',
      },
      {
        key: 'interval',
        label: 'Intervalo médio do modelo',
        value: durationText(expectedTime),
        detail: perYear
          ? `não é prazo · ~${formatNumber(perYear, perYear >= 1 ? 2 : 4)} blocos/ano na média do modelo`
          : 'não é prazo · exige hashrate do worker',
      },
      {
        key: 'cum',
        label: 'Estimativa P(≥1) da sessão',
        value: pctText(cumulativeP),
        detail: shares ? `${formatNumber(shares, 0)} shares observados · próximo hash independente` : 'sem shares retidos na sessão',
      },
    ],
  };
}

/** Simulação pura (espelha simulateDifficultyShift do legado). Sem base -> tudo null. */
export function simulateDifficultyShift(base: BlockBase, pct: number) {
  const mult = 1 + (Number(pct) || 0) / 100;
  const netDiff = base.netDiff ? base.netDiff * mult : null;
  let pBlock: number | null = null;
  if (base.bestDiff && netDiff) pBlock = base.bestDiff / netDiff;
  else if (base.pBlock != null && base.netDiff && netDiff) pBlock = base.pBlock * (base.netDiff / netDiff);
  const expectedTime = base.expectedTime ? base.expectedTime * mult : null;
  let cumulativeP = base.cumulativeP;
  if (base.shares && pBlock != null && pBlock > 0) cumulativeP = 1 - Math.pow(1 - Math.min(pBlock, 1), base.shares);
  return { netDiff, pBlock, expectedTime, cumulativeP };
}

/* ───────────────────────── Best-share vs alvo ───────────────────────── */

export interface TickerRow {
  ts: number | null;
  diff: string;
  gap: string;
  hr: string;
}

export interface BestShareModel {
  insufficient: string | null;
  badges: { pct: string | null; peak: string | null; trend: string };
  cards: Card[];
  ladder: { done: string[]; next: string | null };
  latest: Card[];
  latestAt: number | null;
  latestEstimated: boolean;
  totals: Card[];
  ticker: TickerRow[];
}

const TREND_PT: Record<string, string> = {
  rising: 'subindo',
  falling: 'caindo',
  flat: 'estável',
  insufficient: 'amostra insuficiente',
  up: 'subindo',
  down: 'caindo',
};

const ladderStep = (m: number) => (m >= 1 ? `${formatNumber(m, 0)} %` : `${formatNumber(m, 2)} %`);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() && v.trim() !== '—' ? v.trim() : null);

export function buildBestShare(snap: Snapshot): BestShareModel {
  const prox = obj((snap as unknown as Obj).proximity);
  const lc = obj(prox.live_calc);
  const latest = obj(lc.latest);
  const totals = obj(lc.session_totals);
  const pctCur = toFiniteNumber(prox.pct_of_network_cur, 0);
  const distance = positive(prox.distance_factor);
  const trend = toFiniteNumber(prox.trend_1h_pct);
  const trendLabel = TREND_PT[String(prox.trend_label ?? '')] ?? (prox.trend_label ? String(prox.trend_label) : 'sem tendência');
  const expected = positive(prox.expected_time_seconds) ?? positive(prox.expected_time_secs);
  const perYear = positive(prox.blocks_per_year);
  const pShare = positive(prox.chance_per_share_pct);
  const milestones = Array.isArray(prox.milestones_achieved)
    ? prox.milestones_achieved.map((m) => toFiniteNumber(m)).filter((m): m is number => m != null)
    : [];
  const next = toFiniteNumber(prox.next_milestone_pct);
  const pctNum = (v: number | null, d: number) => (v == null ? null : `${formatNumber(v, d)} %`);
  const ticker = (Array.isArray(lc.ticker) ? lc.ticker.filter(isObj) : [])
    .slice()
    .reverse()
    .map((e) => ({
      ts: toUnixSeconds(e.ts),
      diff: str(e.share_diff_str) ?? '—',
      gap: toFiniteNumber(e.gap) != null ? `Δ ${formatNumber(toFiniteNumber(e.gap)!, 0)} s` : 'Δ —',
      hr: str(e.instantaneous_hr_str) ?? '—',
    }));
  const gap = toFiniteNumber(latest.gap);
  const count = toFiniteNumber(latest.session_share_count_at_time);

  return {
    insufficient: insufficientReason(prox),
    badges: {
      pct: pctCur == null ? null : `${pctNum(pctCur, pctCur < 1 ? 4 : 2)} do alvo`,
      peak: str(prox.all_time_best_diff_str),
      trend: prox.hot_streak === true ? 'dificuldade de share ↑ em 1 h' : 'tendência de share sem alta',
    },
    cards: [
      {
        key: 'hero',
        label: 'Melhor share / alvo',
        value: pctNum(pctCur, pctCur != null && pctCur < 1 ? 4 : 2),
        detail: `razão histórica · melhor ${str(prox.all_time_best_diff_str) ?? '—'}`,
      },
      {
        key: 'chance',
        label: 'Chance por share (modelo)',
        value: pctText(pShare),
        detail: pShare ? 'dificuldade média do share ÷ alvo' : 'sem share médio ou dificuldade válidos',
      },
      {
        key: 'interval',
        label: 'Intervalo médio do modelo',
        value: durationText(expected),
        detail: perYear ? `não é prazo · ~${formatNumber(perYear, perYear >= 1 ? 2 : 4)} blocos/ano na média` : 'não é prazo',
      },
      {
        key: 'distance',
        label: 'Alvo / melhor share',
        value: distance == null ? null : `${distance >= 1000 ? formatNumber(Math.round(distance), 0) : formatNumber(distance, 2)}×`,
        detail: 'razão histórica · não é distância no tempo',
      },
      {
        key: 'trend',
        label: 'Tendência 1 h',
        value: trend == null ? null : `${trend >= 0 ? '+' : ''}${formatNumber(trend, 1)} %`,
        detail: `${trendLabel} · dificuldade média de share`,
      },
    ],
    ladder: { done: milestones.map(ladderStep), next: next == null ? null : ladderStep(next) },
    latestAt: toUnixSeconds(latest.ts),
    latestEstimated: latest.estimated === true,
    latest: [
      { key: 'diff', label: 'Dificuldade do share', value: str(latest.share_diff_str), detail: '= vardiff' },
      { key: 'hashes', label: 'Hashes', value: str(latest.hashes_attempted_str), detail: '= dificuldade × 2³²' },
      { key: 'gap', label: 'Tempo', value: gap == null ? null : `${formatNumber(gap, 0)} s`, detail: '= Δts' },
      { key: 'p', label: 'P(bloco) deste share', value: str(latest.p_block_this_share_pct_str), detail: '= dificuldade ÷ rede' },
      { key: 'hr', label: 'Hashrate implícito', value: str(latest.instantaneous_hr_str), detail: `= hashes ÷ tempo${count != null ? ` · share nº ${formatNumber(count, 0)}` : ''}` },
    ],
    totals: [
      { key: 'shares', label: 'Shares da sessão', value: toFiniteNumber(totals.shares_so_far, 0) != null ? formatNumber(toFiniteNumber(totals.shares_so_far)!, 0) : null, detail: 'desde o início' },
      { key: 'avg', label: 'Dificuldade média', value: str(totals.avg_share_diff_str), detail: 'últimos shares retidos' },
      { key: 'cum', label: 'Estimativa P(≥1) da sessão', value: str(totals.cum_p_block_pct_str), detail: '= 1−(1−p)ⁿ · não é progresso' },
      { key: 'n', label: 'Contagem modelada de blocos', value: str(totals.expected_blocks_str), detail: '= N·p · não é previsão' },
    ],
    ticker,
  };
}

/* ───────────────────────── Evidência da sessão ───────────────────────── */

const EVIDENCE_PT: Record<string, string> = {
  'NO DATA': 'SEM DADOS',
  NO_DATA: 'SEM DADOS',
  SOLVED: 'RESOLVIDO',
  INSUFFICIENT: 'INSUFICIENTE',
  PARTIAL: 'PARCIAL',
  OBSERVED: 'OBSERVADO',
  STALE: 'DESATUALIZADO',
  MISSING: 'AUSENTE',
};
const SHARE_TREND_PT: Record<string, string> = {
  INSUFFICIENT: 'amostra insuficiente',
  STABLE: 'estável',
  INCREASING: 'subindo',
  DECREASING: 'caindo',
};

const secText = (v: unknown): string | null => {
  const n = toFiniteNumber(v, 0);
  if (n == null) return null;
  return n < 120 ? `${formatNumber(n, 0)} s` : `${formatNumber(Math.floor(n / 60), 0)} min`;
};

export function buildSessionEvidence(snap: Snapshot): { state: string; cards: Card[] } {
  const prox = obj((snap as unknown as Obj).proximity);
  const lc = obj(prox.live_calc);
  const se = isObj(prox.session_evidence) ? prox.session_evidence : obj(lc.session_evidence);
  const totals = obj(lc.session_totals);
  const rawState = String(se.evidence_state ?? se.evidence_state_label ?? 'NO DATA');
  const state = EVIDENCE_PT[rawState.toUpperCase()] ?? rawState;
  const int = (v: unknown) => (toFiniteNumber(v, 0) == null ? null : formatNumber(toFiniteNumber(v)!, 0));
  const trend = se.share_diff_trend ?? se.share_difficulty_trend;
  return {
    state,
    cards: [
      { key: 'shares', label: 'Shares da sessão', value: int(se.session_shares ?? totals.shares_so_far), detail: 'contagem do pool na sessão' },
      { key: 'valid', label: 'Shares modelados válidos', value: int(se.valid_modeled_shares), detail: 'dificuldade finita e positiva' },
      { key: 'window', label: 'Janela observada', value: secText(se.observed_window_seconds), detail: se.observed_window_seconds == null ? 'horários não comprovam a janela' : 'primeiro → último share válido' },
      { key: 'age', label: 'Idade do último share', value: secText(se.last_share_age_seconds), detail: 'no instante do snapshot' },
      { key: 'gaps', label: 'Lacunas de dados', value: int(se.data_gaps), detail: se.data_gaps == null ? 'não medido pelo backend' : 'lacunas detectadas' },
      { key: 'avg', label: 'Dificuldade média', value: diffText(positive(se.avg_share_difficulty)), detail: 'média dos shares válidos' },
      { key: 'trend', label: 'Tendência da dificuldade', value: trend == null ? null : SHARE_TREND_PT[String(trend)] ?? String(trend), detail: 'quinto inicial vs quinto final' },
      { key: 'sample', label: 'Amostra', value: int(se.sample_count), detail: 'shares retidos com dificuldade válida' },
    ],
  };
}

/* ───────────────────────── Solo & stats ───────────────────────── */

export function buildSolo(snap: Snapshot): { status: string; cards: Card[] } {
  const prox = obj((snap as unknown as Obj).proximity);
  const hrThs = positive(prox.worker_hashrate_ths);
  const perYear = toFiniteNumber(prox.blocks_per_year, 0);
  const expected = positive(prox.expected_time_seconds) ?? positive(prox.expected_time_secs);
  const pShare = positive(prox.chance_per_share_pct);
  const netDiff = positive(prox.network_difficulty_raw) ?? positive(snap.network?.difficulty);
  return {
    status: prox.insufficient_data === true ? 'DADOS INSUFICIENTES' : positive(prox.best_diff_raw) ? 'PRONTO' : 'SEM DADOS',
    cards: [
      { key: 'net', label: 'Dificuldade da rede', value: str(prox.network_difficulty_str) ?? diffText(netDiff), detail: 'atual' },
      { key: 'hr', label: 'Hashrate do worker', value: hashText(hrThs ? hrThs * 1e12 : null), detail: hrThs ? 'reportado pelo pool' : 'sem hashrate do worker' },
      { key: 'p', label: 'P(bloco) por share', value: pctText(pShare), detail: 'chance modelada por share' },
      { key: 'interval', label: 'Intervalo médio do modelo', value: durationText(expected), detail: 'não é prazo' },
      {
        key: 'year',
        label: 'Média de blocos/ano do modelo',
        value: perYear != null && expected ? formatNumber(perYear, 2) : null,
        detail: 'modelo de entradas constantes',
      },
      { key: 'best', label: 'Melhor dificuldade', value: str(prox.all_time_best_diff_str), detail: 'histórico retido' },
    ],
  };
}

/* ───────────────────────── /api/chart-data ───────────────────────── */

export interface ChartData {
  labels?: unknown[];
  count?: number | null;
  target_diff?: number | null;
  target_bucket?: number | null;
  share_statistics?: Obj | null;
  datasets?: Array<{ data?: unknown[] }>;
}

export type ChartFailure = 'auth' | 'operator' | 'error' | null;

export function chartFailure(error: unknown): ChartFailure {
  if (error == null) return null;
  if (error instanceof ApiError && error.status === 401) return 'auth';
  if (error instanceof ApiError && error.status === 403) return 'operator';
  return 'error';
}

export const CHART_FAILURE_TEXT: Record<Exclude<ChartFailure, null>, string> = {
  auth: 'SEM AUTORIZAÇÃO · entre no painel com sua conta para ver as shares da sessão.',
  operator: 'Dado do operador: as shares da sessão ao vivo não são separadas por conta e não são enviadas para esta conta.',
  error: 'Série indisponível no backend: nenhum valor exibido.',
};

export interface CumModel {
  ts: number[];
  values: (number | null)[];
  last: string | null;
  lastAt: number | null;
}

/** cum_p: labels em ms, valores em % (já multiplicados por 100 no backend). */
export function buildCum(data: ChartData | undefined): CumModel {
  const labels = Array.isArray(data?.labels) ? data!.labels : [];
  const raw = Array.isArray(data?.datasets?.[0]?.data) ? data!.datasets![0].data! : [];
  const ts: number[] = [];
  const values: (number | null)[] = [];
  for (let i = 0; i < Math.min(labels.length, raw.length); i++) {
    const t = toUnixSeconds(labels[i]);
    if (t == null) continue;
    ts.push(t);
    values.push(toFiniteNumber(raw[i], 0, 100));
  }
  const lastIdx = values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop();
  return {
    ts,
    values,
    last: lastIdx == null ? null : pctText(values[lastIdx]! / 100),
    lastAt: lastIdx == null ? null : ts[lastIdx],
  };
}

export interface DistModel {
  buckets: { label: string; count: number }[];
  count: number | null;
  target: string | null;
  targetBucket: number | null;
  summary: { key: string; label: string; value: string | null }[];
  status: 'ok' | 'empty';
}

export function buildDist(data: ChartData | undefined): DistModel {
  const labels = Array.isArray(data?.labels) ? data!.labels : [];
  const raw = Array.isArray(data?.datasets?.[0]?.data) ? data!.datasets![0].data! : [];
  const buckets = labels
    .slice(0, raw.length)
    .map((l, i) => ({ label: String(l), count: toFiniteNumber(raw[i], 0) }))
    .filter((b): b is { label: string; count: number } => b.count != null);
  const stats = obj(data?.share_statistics);
  const noStats = !isObj(data?.share_statistics) || stats.status === 'NO_DATA';
  const d = (v: unknown) => (noStats ? null : diffText(positive(v)));
  const tb = toFiniteNumber(data?.target_bucket, 0);
  const windowText = noStats
    ? null
    : typeof stats.observed_window_seconds === 'number'
      ? secText(stats.observed_window_seconds)
      : toFiniteNumber(stats.window_seconds, 0) != null
        ? secText(stats.window_seconds)
        : null;
  return {
    buckets,
    count: toFiniteNumber(data?.count, 0),
    target: diffText(positive(data?.target_diff)),
    targetBucket: tb != null && tb < buckets.length ? Math.floor(tb) : null,
    status: buckets.length ? 'ok' : 'empty',
    summary: [
      { key: 'p50', label: 'P50', value: d(stats.p50) },
      { key: 'p75', label: 'P75', value: d(stats.p75) },
      { key: 'p90', label: 'P90', value: d(stats.p90) },
      { key: 'p95', label: 'P95', value: d(stats.p95) },
      { key: 'p99', label: 'P99', value: d(stats.p99) },
      { key: 'max', label: 'Máx.', value: d(stats.max) },
      { key: 'sample', label: 'Amostra', value: noStats || toFiniteNumber(stats.sample_count, 0) == null ? null : formatNumber(toFiniteNumber(stats.sample_count)!, 0) },
      { key: 'window', label: 'Janela', value: windowText },
    ],
  };
}
