// Regras puras do painel de telemetria. Nenhuma função inventa valor:
// ausente continua null e vira "—" na tela.
import type { DeviceHealth } from '../api/fleet';
import { formatNumber, toFiniteNumber, toUnixSeconds } from '../ui/format';

export type DeviceState = 'ok' | 'warn' | 'down' | 'nodata';

export const STATE_LABEL: Record<DeviceState, string> = {
  ok: 'NOMINAL',
  warn: 'ATENÇÃO',
  down: 'OFFLINE',
  nodata: 'SEM DADOS',
};

/** Mesmos textos do painel legado (static/src/49-axe-fleet.js, AXE_ISSUE_LABELS). */
export const ISSUE_LABELS: Record<string, string> = {
  high_temperature: 'temperatura alta',
  high_vr_temperature: 'regulador quente',
  low_hashrate: 'hashrate abaixo do esperado',
  zero_hashrate: 'sem hashrate',
  high_hw_error_rate: 'erros de hardware',
  device_warning: 'atenção',
};

/** Problemas que viram estado próprio (OFFLINE / SEM DADOS), não "atenção". */
const STATE_ISSUES = new Set(['device_offline', 'telemetry_stale']);

export function telemetryTs(d: DeviceHealth): number | null {
  return toUnixSeconds(d.telemetry?.ts);
}

export function deviceState(d: DeviceHealth): DeviceState {
  const status = String(d.status ?? '').toUpperCase();
  if (telemetryTs(d) == null) return 'nodata';
  if (status === 'STALE') return 'nodata';
  if (status === 'OFFLINE' || status === '') return 'down';
  const issues = (d.issues ?? []).filter((i) => !STATE_ISSUES.has(i));
  if (status === 'WARNING' || issues.length > 0) return 'warn';
  return 'ok';
}

export function issueLabels(d: DeviceHealth): string[] {
  return (d.issues ?? []).map((i) => ISSUE_LABELS[i]).filter((l): l is string => Boolean(l));
}

const SEVERITY: Record<DeviceState, number> = { down: 0, warn: 1, nodata: 2, ok: 3 };

/** Mais grave primeiro; empate por nome. Não altera o array recebido. */
export function sortBySeverity(devices: DeviceHealth[]): DeviceHealth[] {
  return [...devices].sort((a, b) => {
    const s = SEVERITY[deviceState(a)] - SEVERITY[deviceState(b)];
    return s !== 0 ? s : deviceName(a).localeCompare(deviceName(b));
  });
}

export function deviceName(d: DeviceHealth): string {
  return d.name || d.hostname || d.id;
}

export function countStates(devices: DeviceHealth[]): Record<DeviceState, number> {
  const c: Record<DeviceState, number> = { ok: 0, warn: 0, down: 0, nodata: 0 };
  for (const d of devices) c[deviceState(d)]++;
  return c;
}

/** Leitura mais recente da frota: a evidência mais nova entre as máquinas. */
export function newestTelemetryTs(devices: DeviceHealth[]): number | null {
  let best: number | null = null;
  for (const d of devices) {
    const t = telemetryTs(d);
    if (t != null && (best == null || t > best)) best = t;
  }
  return best;
}

export function vrTemp(d: DeviceHealth): number | null {
  return toFiniteNumber(d.telemetry?.temp_vreg) ?? toFiniteNumber(d.telemetry?.vr_temp);
}

export interface TracePoint {
  t: number;
  v: number;
}

/**
 * Separa a série em trechos contínuos. Pontos nulos são descartados e o
 * traço quebra quando o intervalo passa de 3× a mediana: um buraco no dado
 * aparece como buraco, nunca como uma reta inventada.
 */
export function traceSegments(ts: unknown[], values: unknown[] | undefined): TracePoint[][] {
  if (!values) return [];
  const pts: TracePoint[] = [];
  const n = Math.min(ts.length, values.length);
  for (let i = 0; i < n; i++) {
    const t = toUnixSeconds(ts[i]);
    const v = toFiniteNumber(values[i]);
    if (t != null && v != null) pts.push({ t, v });
  }
  pts.sort((a, b) => a.t - b.t);
  if (pts.length < 2) return pts.length ? [pts] : [];
  const gaps = pts.slice(1).map((p, i) => p.t - pts[i].t).sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  const limit = median > 0 ? median * 3 : Infinity;
  const segs: TracePoint[][] = [[pts[0]]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t - pts[i - 1].t > limit) segs.push([]);
    segs[segs.length - 1].push(pts[i]);
  }
  return segs;
}

export function utcClock(ms: number): string {
  return new Date(ms).toISOString().slice(11, 19);
}

/** Potência com unidade legível: W abaixo de 10 kW, kW até 10 MW, MW acima. */
export function formatPower(w: unknown): { value: string; unit: string } | null {
  const n = toFiniteNumber(w, 0);
  if (n == null) return null;
  if (n >= 1e7) return { value: formatNumber(n / 1e6, 2), unit: 'MW' };
  if (n >= 1e4) return { value: formatNumber(n / 1e3, 1), unit: 'kW' };
  return { value: formatNumber(n, 0), unit: 'W' };
}

const HASH_STEPS = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s', 'PH/s', 'EH/s'];

/** Unidade do traço de hashrate pelo maior ponto: um NerdMiner em kH/s nunca vira "0.00 TH/s". */
export function hashScale(values: unknown[] | undefined): { div: number; unit: string } {
  let max = 0;
  for (const v of values ?? []) {
    const n = toFiniteNumber(v, 0);
    if (n != null && n > max) max = n;
  }
  let i = 0;
  let div = 1;
  while (max / div >= 1000 && i < HASH_STEPS.length - 1) {
    div *= 1000;
    i++;
  }
  return { div, unit: HASH_STEPS[i] };
}
