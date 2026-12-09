// Gráficos (#chart-hashrate-panel, #chart-pool-panel, #chart-bestdiff-panel).
// Origem no legado: loadChartData / CHART_METRICS em static/src/39b-dashboard.js.
// Fonte: GET /api/chart-data?chart=<hashrate|pool|bestdiff>&range=<...>
// (app.py api_chart_data): labels em ms, datasets[0].data, events
// (SHARE_FOUND/BEST_DIFF_BUMP, ts em s). Sem histórico o backend devolve um
// ponto "agora" com `float(... or 0)`: valor <= 0 é ausência, nunca medição.
import { ApiError } from '../../api/client';
import { formatDifficulty, formatHashrate, toFiniteNumber, toUnixSeconds } from '../../ui/format';
import { isObj } from './common';

export type ChartId = 'hashrate' | 'pool' | 'bestdiff';
export type Range = '15m' | '1h' | '6h' | '24h' | '7d' | 'all';

export interface ChartDef {
  id: ChartId;
  title: string;
  anchor: string;
  ranges: Range[];
  kind: 'hashrate' | 'diff';
}

export const CHARTS: ChartDef[] = [
  { id: 'hashrate', title: 'Hashrate do worker', anchor: 'chart-hashrate-panel', ranges: ['15m', '1h', '6h', '24h', '7d', 'all'], kind: 'hashrate' },
  { id: 'pool', title: 'Hashrate da pool', anchor: 'chart-pool-panel', ranges: ['1h', '6h', '24h', '7d', 'all'], kind: 'hashrate' },
  { id: 'bestdiff', title: 'Melhor dificuldade', anchor: 'chart-bestdiff-panel', ranges: ['1h', '6h', '24h', '7d', 'all'], kind: 'diff' },
];

export const DEFAULT_RANGE: Range = '24h';

export const RANGE_TEXT: Record<Range, string> = {
  '15m': '15 min',
  '1h': '1 h',
  '6h': '6 h',
  '24h': '24 h',
  '7d': '7 d',
  all: 'tudo',
};

export interface ChartPoint {
  t: number;
  v: number;
}

export interface ChartMarker {
  t: number;
  type: 'SHARE_FOUND' | 'BEST_DIFF_BUMP';
}

export interface ChartData {
  points: ChartPoint[];
  markers: ChartMarker[];
  shares: number;
  bumps: number;
}

/** Pontos medidos (t em s, v > 0), em ordem; marcadores de evento do mesmo intervalo. */
export function parseChart(raw: unknown): ChartData {
  const body = isObj(raw) ? raw : {};
  const labels = Array.isArray(body.labels) ? body.labels : [];
  const ds = Array.isArray(body.datasets) && isObj(body.datasets[0]) ? body.datasets[0] : {};
  const values = Array.isArray(ds.data) ? ds.data : Array.isArray(ds.values) ? ds.values : [];
  const points: ChartPoint[] = [];
  for (let i = 0; i < Math.min(labels.length, values.length); i++) {
    const t = toUnixSeconds(labels[i]);
    const v = toFiniteNumber(values[i]);
    if (t != null && v != null && v > 0) points.push({ t, v });
  }
  points.sort((a, b) => a.t - b.t);
  const markers: ChartMarker[] = [];
  let shares = 0;
  let bumps = 0;
  for (const e of Array.isArray(body.events) ? body.events : []) {
    if (!isObj(e)) continue;
    const t = toUnixSeconds(e.ts);
    if (t == null) continue;
    if (e.event_type === 'SHARE_FOUND') {
      shares++;
      markers.push({ t, type: 'SHARE_FOUND' });
    } else if (e.event_type === 'BEST_DIFF_BUMP') {
      bumps++;
      markers.push({ t, type: 'BEST_DIFF_BUMP' });
    }
  }
  return { points, markers, shares, bumps };
}

export function formatValue(kind: ChartDef['kind'], v: number): string {
  const f = kind === 'hashrate' ? formatHashrate(v) : formatDifficulty(v);
  return f ? `${f.value} ${f.unit}`.trim() : '—';
}

export type ChartFailure = 'auth' | 'operator' | 'pro' | 'error' | null;

/** 402 = intervalo PRO; 403 OPERATOR_SCOPED_DATA chega como 403 (gráfico da pool só do operador). */
export function chartFailure(error: unknown, chart: ChartId): ChartFailure {
  if (error == null) return null;
  if (!(error instanceof ApiError)) return 'error';
  if (error.status === 402) return 'pro';
  if (error.status === 403 && chart === 'pool') return 'operator';
  if (error.status === 401 || error.status === 403) return 'auth';
  return 'error';
}

export interface Geometry {
  width: number;
  height: number;
  /** Segmentos de polyline (quebra em buracos > 3× a mediana do passo). */
  lines: string[];
  markers: { x: number; type: ChartMarker['type'] }[];
  min: number;
  max: number;
  t0: number;
  t1: number;
}

export const GEO_W = 600;
export const GEO_H = 160;
const PAD = 6;

/** Coordenadas SVG por atributo (sem style): eixo x = tempo, y = valor. */
export function geometry(data: ChartData): Geometry | null {
  const pts = data.points;
  if (pts.length === 0) return null;
  const t0 = pts[0].t;
  const t1 = pts[pts.length - 1].t;
  let min = Math.min(...pts.map((p) => p.v));
  let max = Math.max(...pts.map((p) => p.v));
  if (max - min < max * 0.1) {
    const mid = (max + min) / 2;
    min = mid * 0.95;
    max = mid * 1.05;
  }
  const span = t1 - t0 || 1;
  const x = (t: number) => (pts.length === 1 ? GEO_W / 2 : PAD + ((t - t0) / span) * (GEO_W - 2 * PAD));
  const y = (v: number) => GEO_H - PAD - ((v - min) / (max - min || 1)) * (GEO_H - 2 * PAD);
  const gaps = pts.slice(1).map((p, i) => p.t - pts[i].t).sort((a, b) => a - b);
  const limit = gaps.length ? gaps[Math.floor(gaps.length / 2)] * 3 || Infinity : Infinity;
  const segs: ChartPoint[][] = [[pts[0]]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t - pts[i - 1].t > limit) segs.push([]);
    segs[segs.length - 1].push(pts[i]);
  }
  const lines = segs.map((seg) => seg.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' '));
  const markers = data.markers
    .filter((m) => m.type === 'BEST_DIFF_BUMP' && m.t >= t0 && m.t <= t1 && pts.length > 1)
    .map((m) => ({ x: Number(x(m.t).toFixed(1)), type: m.type }));
  return { width: GEO_W, height: GEO_H, lines, markers, min, max, t0, t1 };
}
