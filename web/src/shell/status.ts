// Derivações da faixa de status. Mesma origem do painel legado
// (static/src/39b-dashboard.js: renderTopbarMetrics, renderStatusBar,
// buildOperationConsoleModel) e services/sse.py para a temperatura.
// Nada aqui inventa valor: ausente -> null, e o veredito nunca afirma saúde
// que o snapshot não mostra.
import type { Snapshot } from '../api/types';
import { STALE_AFTER_SEC, freshness } from '../telemetry/freshness';
import { formatHashrate, toFiniteNumber, toUnixSeconds } from '../ui/format';

export type Verdict =
  | 'Sem conexão'
  | 'Aguardando dados'
  | 'Dados desatualizados'
  | 'Sem worker na pool'
  | 'Máquinas minerando · pool sem worker'
  | 'Hashrate não informado'
  | 'Minerando'
  | 'Ocioso';

/** Uma leitura da faixa com o horário da SUA fonte (não o do snapshot inteiro). */
export interface Sourced<T> {
  value: T | null;
  observedAtSec: number | null;
  /** A fonte sinalizou dado de reserva (worker.stale/_stale): nunca "ao vivo". */
  forceStale: boolean;
}

export interface StatusModel {
  verdict: Verdict;
  /** Último poll falhou: as leituras são a última recebida, nunca "ao vivo". */
  lastKnown: boolean;
  /** Hashrate somado pelas próprias máquinas (/api/axe-fleet/health). */
  machineHashrate: Sourced<{ value: string; unit: string }>;
  /** Hashrate que a pool vê para o worker (snapshot.worker). */
  hashrate: Sourced<{ value: string; unit: string }>;
  workers: Sourced<number>;
  maxTempC: Sourced<number>;
  lastShareAgeSec: Sourced<number>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

const EMPTY: Sourced<never> = { value: null, observedAtSec: null, forceStale: false };

/** Status do equipamento que o legado trata como "dado antigo" mesmo com ts recente. */
const OLD_DEVICE_STATUS = new Set(['OFFLINE', 'STALE']);

/**
 * Maior temperatura plausível (-40..150 °C) da frota local, só entre
 * equipamentos com leitura própria em dia: ts próprio com no máximo
 * STALE_AFTER_SEC (150 s) e status diferente de OFFLINE/STALE — mesmo critério
 * de "antigo" do legado (static/src/39b-dashboard.js:233-235). O cache do
 * backend nunca é podado, então um equipamento que parou de enviar há dias
 * continua no snapshot; incluí-lo deixaria um 95 °C velho esconder um 80 °C
 * ao vivo. Devolve o valor com o ts do equipamento mais quente; nenhum
 * equipamento em dia -> null.
 * Formato real (app.py _cache_axe_telemetry): dict plano com temperature/ts/
 * status; telemetry/_telemetry aninhados ficam como alternativa.
 */
export function maxFleetTemperature(fleet: unknown, nowMs: number): { value: number; observedAtSec: number } | null {
  if (!Array.isArray(fleet)) return null;
  let best: { value: number; observedAtSec: number } | null = null;
  for (const device of fleet) {
    if (!isObject(device)) continue;
    const tel = isObject(device.telemetry) ? device.telemetry : isObject(device._telemetry) ? device._telemetry : {};
    if (OLD_DEVICE_STATUS.has(String(device.status ?? tel.status ?? '').toUpperCase())) continue;
    const ts = toUnixSeconds(tel.ts ?? device.ts);
    if (ts === null || freshness(ts, nowMs, STALE_AFTER_SEC).state !== 'live') continue;
    const t = toFiniteNumber(tel.temperature ?? device.temperature, -40, 150);
    if (t !== null && (best === null || t > best.value)) best = { value: t, observedAtSec: ts };
  }
  return best;
}

/** Leitura da frota local, vinda de /api/axe-fleet/health. */
export interface MachineReading {
  /** Soma em H/s das máquinas; null quando a frota não informou. */
  hs: number | null;
  /** ts da telemetria mais nova da frota (segundos). */
  observedAtSec: number | null;
}

/** As máquinas têm hashrate > 0 com telemetria em dia (mesmo limite da faixa). */
export function machinesHashing(m: MachineReading | undefined, nowMs: number): boolean {
  if (!m || m.hs === null || m.hs <= 0) return false;
  return freshness(m.observedAtSec, nowMs, STALE_AFTER_SEC).state === 'live';
}

function machineReading(m: MachineReading | undefined): Sourced<{ value: string; unit: string }> {
  if (!m) return EMPTY;
  return { value: formatHashrate(m.hs), observedAtSec: m.observedAtSec, forceStale: false };
}

export interface DeriveOptions {
  /** Último poll falhou: o veredito não pode afirmar estado atual, e as leituras viram "última leitura". */
  connectionError?: boolean;
  machines?: MachineReading;
}

export function deriveStatus(snap: Snapshot | undefined, nowMs: number, opts: DeriveOptions = {}): StatusModel {
  const lastKnown = opts.connectionError === true;
  if (!snap) {
    return {
      verdict: lastKnown ? 'Sem conexão' : 'Aguardando dados',
      lastKnown,
      machineHashrate: EMPTY,
      hashrate: EMPTY,
      workers: EMPTY,
      maxTempC: EMPTY,
      lastShareAgeSec: EMPTY,
    };
  }

  const worker = isObject(snap.worker) ? snap.worker : null;
  const workerStale = worker?.stale === true || worker?._stale === true;
  const hs = worker ? toFiniteNumber(worker.hashrate, 0) : null;
  // Mesmo guarda de freshness(): ts no futuro distante ou pré-gênese -> sem idade.
  const lastShareAge = worker ? freshness(toUnixSeconds(worker.lastSubmission), nowMs).ageSec : null;
  // Na falha da API de usuário o poller reaproveita o worker anterior (_stale) e
  // all_workers volta vazio (services/polling.py:451,606): 0 seria inventado.
  const workerCount = Array.isArray(snap.all_workers)
    ? workerStale && snap.all_workers.length === 0
      ? null
      : snap.all_workers.length
    : null;

  const fresh = freshness(snap.ts, nowMs, STALE_AFTER_SEC);
  let verdict: Verdict;
  if (lastKnown) verdict = 'Sem conexão';
  else if (fresh.state === 'unknown') verdict = 'Aguardando dados';
  else if (fresh.state === 'stale' || workerStale) verdict = 'Dados desatualizados';
  else if (!worker) verdict = machinesHashing(opts.machines, nowMs) ? 'Máquinas minerando · pool sem worker' : 'Sem worker na pool';
  else if (hs === null) verdict = 'Hashrate não informado';
  else verdict = hs > 0 ? 'Minerando' : 'Ocioso';

  // Hashrate, workers e última share vêm do poll da pool, gravado no snapshot.
  const snapTs = toFiniteNumber(snap.ts);
  const fromWorker = <T>(value: T | null): Sourced<T> => ({ value, observedAtSec: snapTs, forceStale: workerStale });
  const temp = maxFleetTemperature(snap.axe_fleet, nowMs);

  return {
    verdict,
    lastKnown,
    machineHashrate: machineReading(opts.machines),
    hashrate: fromWorker(formatHashrate(hs)),
    workers: fromWorker(workerCount),
    maxTempC: temp ? { value: temp.value, observedAtSec: temp.observedAtSec, forceStale: false } : EMPTY,
    lastShareAgeSec: fromWorker(lastShareAge),
  };
}
