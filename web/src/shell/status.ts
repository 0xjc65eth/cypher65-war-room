// Derivações da faixa de status. Mesma origem do painel legado
// (static/src/39b-dashboard.js: renderTopbarMetrics, renderStatusBar,
// buildOperationConsoleModel) e services/sse.py para a temperatura.
// Nada aqui inventa valor: ausente -> null, e o veredito nunca afirma saúde
// que o snapshot não mostra.
import type { Snapshot } from '../api/types';
import { freshness } from '../telemetry/freshness';
import { formatHashrate, toFiniteNumber, toUnixSeconds } from '../ui/format';

export type Verdict =
  | 'Aguardando dados'
  | 'Dados desatualizados'
  | 'Sem worker na pool'
  | 'Hashrate não informado'
  | 'Minerando'
  | 'Ocioso';

export interface StatusModel {
  verdict: Verdict;
  hashrate: { value: string; unit: string } | null;
  workers: number | null;
  maxTempC: number | null;
  lastShareAgeSec: number | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Maior temperatura plausível (-40..150 °C) da frota local; nenhuma -> null. */
export function maxFleetTemperature(fleet: unknown): number | null {
  if (!Array.isArray(fleet)) return null;
  let max: number | null = null;
  for (const device of fleet) {
    if (!isObject(device)) continue;
    const tel = isObject(device.telemetry) ? device.telemetry : isObject(device._telemetry) ? device._telemetry : {};
    const raw = tel.temperature ?? device.temperature;
    const t = toFiniteNumber(raw, -40, 150);
    if (t !== null && (max === null || t > max)) max = t;
  }
  return max;
}

export function deriveStatus(snap: Snapshot | undefined, nowMs: number): StatusModel {
  if (!snap) return { verdict: 'Aguardando dados', hashrate: null, workers: null, maxTempC: null, lastShareAgeSec: null };

  const worker = isObject(snap.worker) ? snap.worker : null;
  const hs = worker ? toFiniteNumber(worker.hashrate, 0) : null;
  const lastShareSec = worker ? toUnixSeconds(worker.lastSubmission) : null;

  const fresh = freshness(snap.ts, nowMs);
  let verdict: Verdict;
  if (fresh.state === 'unknown') verdict = 'Aguardando dados';
  else if (fresh.state === 'stale' || worker?.stale === true || worker?._stale === true) verdict = 'Dados desatualizados';
  else if (!worker) verdict = 'Sem worker na pool';
  else if (hs === null) verdict = 'Hashrate não informado';
  else verdict = hs > 0 ? 'Minerando' : 'Ocioso';

  return {
    verdict,
    hashrate: formatHashrate(hs),
    workers: Array.isArray(snap.all_workers) ? snap.all_workers.length : null,
    maxTempC: maxFleetTemperature(snap.axe_fleet),
    lastShareAgeSec: lastShareSec === null ? null : Math.max(0, Math.floor(nowMs / 1000 - lastShareSec)),
  };
}
