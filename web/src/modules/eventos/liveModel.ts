// Live Mining (#live-mining-panel, "Fleet Command Center"), somente leitura.
// Origem no legado: static/src/48-fleet-cc.js (_ccKpiAgg, _ccRenderFleet,
// _ccRenderExceptions, _ccRenderThermal, _ccRenderNetwork,
// renderFleetCommandCenter) e buildCommandCenterRows em static/src/49-axe-fleet.js.
// Fontes: GET /api/axe-fleet/summary (axe_fleet/routes.py fleet_summary) e o
// snapshot (network, pool, proximity.live_calc). Ausente -> null, nunca 0 inventado.
import type { Snapshot } from '../../api/types';
import { formatDifficulty, formatHashrate, formatNumber, toFiniteNumber } from '../../ui/format';
import { clock, humanSecs, isObj, parseDiff } from './common';

/** Formato de /api/axe-fleet/summary (só o que a seção lê). */
export interface SummaryTelemetry {
  hashrate_hs?: number | null;
  hashrate_str?: string | null;
  temperature?: number | null;
  chip_temp?: number | null;
  vr_temp?: number | null;
  fan_rpm?: number | null;
  fan_speed?: number | null;
  power_watts?: number | null;
  efficiency_jth?: number | null;
  shares_accepted?: number | null;
  shares_rejected?: number | null;
  shares_stale?: number | null;
  hw_error_pct?: number | null;
  best_diff?: string | number | null;
  last_share_ts?: number | string | null;
  age_seconds?: number | null;
}

export interface SummaryDevice {
  id: string;
  name?: string | null;
  ip_address?: string | null;
  model?: string | null;
  manufacturer?: string | null;
  status?: string | null;
  agent_managed?: number | boolean | null;
  latency_ms?: number | null;
  advice?: string[] | null;
  capabilities?: string[] | null;
  _telemetry?: SummaryTelemetry | null;
  _health?: { score?: number | null; label?: string | null } | null;
}

export interface FleetSummary {
  total_devices?: number | null;
  devices?: SummaryDevice[];
}

export type Tone = 'ok' | 'warn' | 'bad' | 'mute';
export type TempBand = 'ok' | 'warn' | 'hot' | 'crit' | 'mute';

export interface WorkerRow {
  id: string;
  name: string;
  model: string;
  agent: boolean;
  status: string;
  statusText: string;
  tone: Tone;
  hashrate: string | null;
  temp: number | null;
  chipTemp: number | null;
  vrTemp: number | null;
  power: number | null;
  eff: number | null;
  fanRpm: number | null;
  fanPct: number | null;
  shares: { a: number | null; s: number | null; r: number | null };
  rejectPct: number | null;
  /** true = taxa de erro de hardware do firmware (hw_error_pct), não rejeição da pool. */
  rejectIsHw: boolean;
  lastShareAgeSec: number | null;
  latencyMs: number | null;
  health: number | null;
  bestDiff: number | null;
  advice: string[];
  hasCommands: boolean;
  telemetryAgeSec: number | null;
}

export interface Kpi {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  detail: string;
}

const ONLINE = new Set(['ONLINE', 'HASHING']);
const WARNING = new Set(['WARNING', 'IDLE', 'PAUSED']);
const STATUS_TEXT: Record<string, string> = {
  ONLINE: 'online',
  HASHING: 'minerando',
  WARNING: 'atenção',
  IDLE: 'ocioso',
  PAUSED: 'pausado',
  OFFLINE: 'offline',
  STALE: 'sem telemetria recente',
  ERROR: 'erro',
  CRITICAL: 'crítico',
};

export function toneOf(status: string): Tone {
  if (ONLINE.has(status)) return 'ok';
  if (WARNING.has(status)) return 'warn';
  if (status === 'OFFLINE' || status === 'ERROR' || status === 'CRITICAL' || status === 'STALE') return 'bad';
  return 'mute';
}

/** ≤60 ok · 60–70 atenção · 70–80 quente · >80 crítico (_ccTempBand). */
export function tempBand(t: number | null): TempBand {
  if (t == null) return 'mute';
  if (t <= 60) return 'ok';
  if (t <= 70) return 'warn';
  if (t <= 80) return 'hot';
  return 'crit';
}

const num = (v: unknown, min = -Infinity) => (typeof v === 'boolean' ? null : toFiniteNumber(v, min));

function lastShareAge(raw: unknown, nowSec: number): number | null {
  if (raw == null || raw === '') return null;
  let t = Number(raw);
  if (!Number.isFinite(t) || t > 1e12) t = Date.parse(String(raw)) / 1000;
  if (!Number.isFinite(t) || t <= 0) return null;
  return Math.max(0, Math.floor(nowSec - t));
}

/** Exceção primeiro (problemas sobem), depois nome — buildCommandCenterRows. */
const ORDER: Record<string, number> = { WARNING: 0, IDLE: 0, PAUSED: 0, OFFLINE: 1, ERROR: 1, CRITICAL: 1, STALE: 1, ONLINE: 2, HASHING: 2 };

export function buildRows(devices: SummaryDevice[], nowSec: number): WorkerRow[] {
  const rows = devices.map((d): WorkerRow => {
    const t = (isObj(d._telemetry) ? d._telemetry : {}) as SummaryTelemetry;
    const status = String(d.status || 'OFFLINE').toUpperCase();
    const a = num(t.shares_accepted, 0);
    const r = num(t.shares_rejected, 0);
    const s = num(t.shares_stale, 0);
    const total = (a ?? 0) + (r ?? 0);
    const hw = num(t.hw_error_pct, 0);
    const hr = formatHashrate(t.hashrate_hs);
    return {
      id: d.id,
      name: String(d.name || d.ip_address || '?'),
      model: [d.manufacturer, d.model].filter(Boolean).join(' · '),
      agent: d.agent_managed === true || d.agent_managed === 1,
      status,
      statusText: STATUS_TEXT[status] ?? status.toLowerCase(),
      tone: toneOf(status),
      hashrate: hr ? `${hr.value} ${hr.unit}` : null,
      temp: num(t.temperature),
      chipTemp: num(t.chip_temp),
      vrTemp: num(t.vr_temp),
      power: num(t.power_watts, 0),
      eff: num(t.efficiency_jth, 0),
      fanRpm: num(t.fan_rpm, 0),
      fanPct: num(t.fan_speed, 0),
      shares: { a, s, r },
      rejectPct: total > 0 ? (hw ?? ((r ?? 0) / total) * 100) : null,
      rejectIsHw: total > 0 && hw != null,
      lastShareAgeSec: lastShareAge(t.last_share_ts, nowSec),
      latencyMs: num(d.latency_ms, 0),
      // Sem telemetria o backend manda score 0 e label 'unknown': ausência, não saúde 0.
      health: isObj(d._health) && d._health.label !== 'unknown' && isObj(d._telemetry) ? num(d._health.score, 0) : null,
      bestDiff: parseDiff(t.best_diff),
      advice: Array.isArray(d.advice) ? d.advice.map(String) : [],
      hasCommands: Array.isArray(d.capabilities) && d.capabilities.length > 0,
      telemetryAgeSec: num(t.age_seconds, 0),
    };
  });
  return rows.sort((x, y) => (ORDER[x.status] ?? 3) - (ORDER[y.status] ?? 3) || x.name.localeCompare(y.name));
}

/**
 * KPIs da frota (_ccKpiAgg): hashrate soma o valor atual já qualificado pelo
 * endpoint; temperatura, potência, eficiência e latência só de equipamentos
 * alcançáveis (contadores de um offline não viram medição ao vivo).
 */
export function buildKpis(devices: SummaryDevice[], rows: WorkerRow[]): Kpi[] {
  const reachable = rows.filter((r) => r.tone === 'ok' || r.status === 'WARNING');
  let hrSum = 0;
  let hrN = 0;
  for (const d of devices) {
    const v = num(isObj(d._telemetry) ? d._telemetry.hashrate_hs : null, 0);
    if (v != null) {
      hrSum += v;
      hrN++;
    }
  }
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x != null);
    return v.length ? v.reduce((p, c) => p + c, 0) / v.length : null;
  };
  const powers = reachable.map((r) => r.power).filter((x): x is number => x != null);
  const temp = avg(reachable.map((r) => r.temp));
  const eff = avg(reachable.map((r) => r.eff));
  const ping = avg(reachable.map((r) => r.latencyMs));
  const online = rows.filter((r) => ONLINE.has(r.status)).length;
  const warning = rows.filter((r) => r.status === 'WARNING').length;
  const offline = rows.length - online - warning;
  const hr = hrN ? formatHashrate(hrSum) : null;
  return [
    { key: 'hr', label: 'Hashrate total', value: hr?.value ?? null, unit: hr?.unit, detail: hrN ? `soma de ${hrN} equipamento(s)` : 'nenhum equipamento mediu hashrate' },
    { key: 'online', label: 'Online', value: String(online), detail: 'online ou minerando' },
    { key: 'warning', label: 'Em atenção', value: String(warning), detail: 'degradados, mas alcançáveis' },
    { key: 'offline', label: 'Offline', value: String(offline), detail: 'sem resposta ou sem telemetria recente' },
    { key: 'temp', label: 'Temperatura média', value: temp != null ? formatNumber(temp, 1) : null, unit: temp != null ? '°C' : undefined, detail: temp != null ? 'equipamentos alcançáveis' : 'nenhuma temperatura medida' },
    {
      key: 'power',
      label: 'Potência',
      value: powers.length ? formatNumber(powers.reduce((p, c) => p + c, 0) / 1000, 2) : null,
      unit: powers.length ? 'kW' : undefined,
      detail: powers.length ? `${powers.length} equipamento(s) medem potência` : 'nenhuma potência medida',
    },
    { key: 'eff', label: 'Eficiência média', value: eff != null ? formatNumber(eff, 1) : null, unit: eff != null ? 'J/TH' : undefined, detail: eff != null ? 'firmware ou W ÷ TH' : 'sem potência e hashrate juntos' },
    {
      key: 'ping',
      label: 'Latência média',
      value: ping != null ? String(Math.round(ping)) : null,
      unit: ping != null ? 'ms' : undefined,
      detail: ping != null ? 'sonda TCP do servidor' : 'sem sonda (equipamentos via agente ou offline)',
    },
  ];
}

export interface Exception {
  id: string;
  name: string;
  tone: Tone;
  reason: string;
}

export function buildExceptions(rows: WorkerRow[]): Exception[] {
  return rows
    .filter((r) => !ONLINE.has(r.status))
    .map((r) => ({
      id: r.id,
      name: r.name,
      tone: r.status === 'WARNING' ? 'warn' : 'bad',
      reason: r.advice[0] ?? (r.status === 'WARNING' ? 'degradado — conferir telemetria' : 'sem resposta do equipamento'),
    }));
}

export function bestShare(rows: WorkerRow[]): { value: string; worker: string } | null {
  let best: WorkerRow | null = null;
  for (const r of rows) if (r.bestDiff != null && r.bestDiff > 0 && (!best || r.bestDiff > (best.bestDiff ?? 0))) best = r;
  if (!best) return null;
  const f = formatDifficulty(best.bestDiff);
  return f ? { value: `${f.value} ${f.unit}`.trim(), worker: best.name } : null;
}

export interface NetCell {
  key: string;
  label: string;
  value: string | null;
  detail: string;
}

/** Faixa rede/pool (_ccRenderNetwork). O intervalo é média de modelo, não contagem regressiva. */
export function buildNetwork(snap: Snapshot | undefined): NetCell[] {
  const s = (snap ?? {}) as Snapshot & Record<string, unknown>;
  const net: Record<string, unknown> = isObj(s.network) ? s.network : {};
  const pool: Record<string, unknown> = isObj(s.pool) ? s.pool : {};
  const prox = isObj(s.proximity) ? s.proximity : null;
  const lc: Record<string, unknown> = prox && isObj(prox.live_calc) ? prox.live_calc : {};
  const diff = formatDifficulty(net.difficulty);
  const hr = formatHashrate(net.hashrate);
  const height = num(net.height, 1);
  const interval = toFiniteNumber(lc.expected_time_seconds, 1) ?? (prox ? toFiniteNumber(prox.expected_time_seconds, 1) ?? toFiniteNumber(prox.time_to_block, 1) : null);
  const workers = num(pool.workers, 0);
  const since = num(pool.lastBlockTime, 1);
  return [
    { key: 'diff', label: 'Dificuldade da rede', value: diff ? `${diff.value} ${diff.unit}`.trim() : null, detail: diff ? 'rede Bitcoin' : 'dificuldade ausente no snapshot' },
    { key: 'nethr', label: 'Hashrate da rede', value: hr ? `${hr.value} ${hr.unit}` : null, detail: hr ? 'estimativa da rede' : 'hashrate da rede ausente' },
    { key: 'height', label: 'Altura', value: height != null ? `#${Math.round(height)}` : null, detail: height != null ? 'último bloco conhecido' : 'altura ausente' },
    {
      key: 'interval',
      label: 'Intervalo médio do modelo',
      value: interval != null ? humanSecs(interval) : null,
      detail:
        interval != null
          ? 'estimativa estatística com hashrate e dificuldade constantes; não é contagem regressiva nem garantia'
          : prox
            ? 'modelo sem hashrate ou dificuldade suficientes'
            : 'modelo de probabilidade indisponível para esta conta',
    },
    { key: 'pworkers', label: 'Workers na pool', value: workers != null ? String(Math.round(workers)) : null, detail: workers != null ? 'API da pool' : 'pool não informou' },
    { key: 'plast', label: 'Último bloco da pool', value: since != null ? `há ${humanSecs(since)}` : null, detail: since != null ? 'segundos desde o último bloco da pool' : 'pool não informou' },
  ];
}

export interface TickerShare {
  key: string;
  ts: number;
  time: string;
  diff: string;
  gap: string | null;
}

/** Shares recentes do ticker do live-calc (até 12), mais novas primeiro. */
export function buildTicker(snap: Snapshot | undefined): TickerShare[] | null {
  const s = (snap ?? {}) as Snapshot & Record<string, unknown>;
  const prox = isObj(s.proximity) ? s.proximity : null;
  const lc = prox && isObj(prox.live_calc) ? prox.live_calc : null;
  if (!lc || !Array.isArray(lc.ticker)) return null;
  return lc.ticker
    .filter(isObj)
    .map((e, i) => {
      const gap = toFiniteNumber(e.gap, 0);
      const raw = formatDifficulty(e.share_diff_raw);
      return {
        key: `${String(e.ts)}-${i}`,
        ts: toFiniteNumber(e.ts, 0) ?? 0,
        time: clock(e.ts) ?? '--:--:--',
        diff: typeof e.share_diff_str === 'string' && e.share_diff_str ? e.share_diff_str : raw ? `${raw.value} ${raw.unit}`.trim() : '—',
        gap: gap != null ? `${formatNumber(gap, 1)} s` : null,
      };
    })
    .sort((a, b) => b.ts - a.ts);
}
