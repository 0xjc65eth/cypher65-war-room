// Modelo de "Frota" (somente leitura). Origem no legado:
// templates/dashboard.html#section-fleet ("WORKERS / POOL": Raio X + estado do
// worker) e renderHostCore em static/src/39b-dashboard.js. Fonte única:
// /api/snapshot (worker, network, all_workers, axe_fleet, proximity,
// alerts_recent). Ausente -> null com motivo; zero só quando a fonte prova.
import type { Snapshot } from '../../api/types';
import { observedWorkers, workerSourceStale } from '../../shell/status';
import { formatDifficulty, formatHashrate, formatNumber, groupDigits, toFiniteNumber, toUnixSeconds } from '../../ui/format';
import { flagged, isObj } from './common';

export interface FrotaReading {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  observedAtSec: number | null;
  forceStale: boolean;
  lastKnown: boolean;
  note: string;
}

export interface FrotaModel {
  readings: FrotaReading[];
  probability: FrotaReading;
  /** Conta nomeada: worker e lista da pool fora do escopo (texto próprio). */
  scopeNote: string | null;
  emptyReason: string | null;
}

/**
 * Chance de uma share virar bloco, em %. O backend manda razão decimal
 * (services/proximity.py chance_per_share_pct = chance_raw / net_diff) e usa
 * 0.0 quando não tem base: <= 0 vira null, nunca "0 %".
 */
export function chancePerSharePct(raw: unknown): number | null {
  const n = toFiniteNumber(raw);
  if (n === null || n <= 0 || n > 1) return null;
  return n * 100;
}

/** "1,23 × 10^-10" — valores minúsculos não viram "~0 %". */
export function formatTinyPct(pct: number): string {
  if (pct >= 0.01) return formatNumber(pct, 4);
  const [m, e] = pct.toExponential(2).split('e');
  return `${m.replace('.', ',')} × 10^${Number(e)}`;
}

/** Equipamentos locais do snapshot (formato plano de app.py _cache_axe_telemetry). */
export function localFleet(snap: Snapshot): { online: number; total: number; observedAtSec: number | null } | null {
  if (!Array.isArray(snap.axe_fleet)) return null;
  const devices = snap.axe_fleet.filter(isObj);
  let newest: number | null = null;
  let online = 0;
  for (const d of devices) {
    const tel = isObj(d.telemetry) ? d.telemetry : {};
    const ts = toUnixSeconds(tel.ts ?? d.ts);
    if (ts !== null && (newest === null || ts > newest)) newest = ts;
    if (String(d.status ?? tel.status ?? '').toUpperCase() === 'ONLINE') online += 1;
  }
  return { online, total: devices.length, observedAtSec: newest };
}

export function buildFrota(snap: Snapshot | undefined, lastKnown: boolean): FrotaModel {
  const none = lastKnown ? 'nenhuma resposta do servidor ainda' : 'aguardando o primeiro snapshot';
  const r = (key: string, label: string, note: string): FrotaReading => ({
    key,
    label,
    value: null,
    observedAtSec: null,
    forceStale: false,
    lastKnown,
    note,
  });
  if (!snap) {
    return {
      readings: [
        r('worker-hr', 'Hashrate do worker', none),
        r('net-hr', 'Hashrate da rede', none),
        r('best', 'Melhor share', none),
        r('height', 'Altura da rede', none),
        r('local', 'Equipamentos locais online', none),
        r('pool', 'Workers da pool com hashrate', none),
        r('alerts', 'Alertas recentes', none),
      ],
      probability: r('chance', 'Chance por share (estimativa)', none),
      scopeNote: null,
      emptyReason: lastKnown ? 'Sem conexão com o servidor: nenhum snapshot recebido.' : null,
    };
  }

  const ts = toFiniteNumber(snap.ts);
  const worker = isObj(snap.worker) ? snap.worker : null;
  const net = isObj(snap.network) ? snap.network : null;
  const workerStale = flagged(snap.pool) || workerSourceStale(snap);
  const netStale = flagged(net);
  const outOfScope = !worker && snap.tenant_scope ? 'worker da pool fora do escopo desta conta' : null;
  const noWorker = outOfScope ?? 'a pool não informou o worker selecionado';
  const base = { observedAtSec: ts, lastKnown };

  const whr = worker ? formatHashrate(worker.hashrate) : null;
  const nhr = net ? formatHashrate(net.hashrate) : null;
  const best = worker ? formatDifficulty(worker.bestDifficulty ?? worker.best_diff) : null;
  const height = net ? toFiniteNumber(net.height, 1) : null;

  const local = localFleet(snap);
  const localReading: FrotaReading = {
    key: 'local',
    label: 'Equipamentos locais online',
    value: local && local.total > 0 ? `${local.online}/${local.total}` : null,
    observedAtSec: local?.observedAtSec ?? null,
    forceStale: false,
    lastKnown,
    note: !local
      ? 'frota local não informada no snapshot'
      : local.total === 0
        ? 'nenhum equipamento local no snapshot'
        : `${Math.round((local.online / local.total) * 100)}% com status ONLINE`,
  };

  // Workers da pool: online = hashrate informado > 0 (regra do Raio X legado),
  // sem transformar hashrate ausente em 0.
  const count = observedWorkers(snap);
  const list = Array.isArray(snap.all_workers) ? snap.all_workers.filter(isObj) : [];
  const withHr = list.filter((w) => (toFiniteNumber(w.hashrate ?? w.hashrate1m ?? w.hashrate1h ?? w.hr, 0) ?? 0) > 0).length;
  const poolReading: FrotaReading = {
    key: 'pool',
    label: 'Workers da pool com hashrate',
    value: count.value === null ? null : `${withHr}/${count.value}`,
    ...base,
    forceStale: workerStale,
    note: count.reason ?? 'hashrate > 0 informado pela pool',
  };

  const alerts = Array.isArray((snap as unknown as Record<string, unknown>).alerts_recent)
    ? ((snap as unknown as Record<string, unknown>).alerts_recent as unknown[])
    : null;
  const alertsReading: FrotaReading = {
    key: 'alerts',
    label: 'Alertas recentes',
    value: alerts === null ? null : String(alerts.length),
    ...base,
    forceStale: false,
    note: alerts === null ? 'alertas não informados no snapshot' : alerts.length ? 'alertas no snapshot' : 'nenhum alerta no snapshot',
  };

  const prox = isObj((snap as unknown as Record<string, unknown>).proximity) ? ((snap as unknown as Record<string, unknown>).proximity as Record<string, unknown>) : null;
  const source = prox ? prox.chance_per_share_source : null;
  // Base declarada pelo backend (services/proximity.py chance_source): sem base, sem número.
  const pct = prox && source !== 'none' ? chancePerSharePct(prox.chance_per_share_pct) : null;
  const basis =
    source === 'avg'
      ? 'base: dificuldade média das shares da sessão'
      : source === 'best'
        ? 'base: melhor share histórica (não uma share típica; superestima a chance de uma share comum)'
        : 'base não informada pelo servidor';
  const probability: FrotaReading = {
    key: 'chance',
    label: 'Chance por share (estimativa)',
    value: pct === null ? null : formatTinyPct(pct),
    unit: pct === null ? undefined : '%',
    ...base,
    forceStale: workerStale,
    note:
      pct === null
        ? 'sem base para a estimativa neste snapshot'
        : `estimativa estatística por share · ${basis} · supõe hashes independentes e dificuldade constante · não é prazo nem promessa`,
  };

  const readings: FrotaReading[] = [
    {
      key: 'worker-hr',
      label: 'Hashrate do worker',
      value: whr?.value ?? null,
      unit: whr?.unit,
      ...base,
      forceStale: workerStale,
      note: !worker ? noWorker : whr === null ? 'hashrate não informado' : 'informado pela pool',
    },
    {
      key: 'net-hr',
      label: 'Hashrate da rede',
      value: nhr?.value ?? null,
      unit: nhr?.unit,
      ...base,
      forceStale: netStale,
      note: nhr === null ? 'hashrate da rede não informado' : netStale ? 'rede em cache' : 'referência da rede Bitcoin',
    },
    {
      key: 'best',
      label: 'Melhor share',
      value: best?.value ?? null,
      unit: best?.unit,
      ...base,
      forceStale: workerStale,
      note: !worker ? noWorker : best === null ? 'melhor share não informada' : 'histórico do worker',
    },
    {
      key: 'height',
      label: 'Altura da rede',
      value: height === null ? null : groupDigits(height),
      unit: 'blocos',
      ...base,
      forceStale: netStale,
      note: height === null ? 'rede não informada' : 'última altura informada',
    },
    localReading,
    poolReading,
    alertsReading,
  ];

  return {
    readings,
    probability,
    scopeNote: outOfScope
      ? 'Conta nomeada: o worker e a lista de workers da pool pertencem ao operador e ficam fora do escopo desta conta.'
      : null,
    emptyReason: null,
  };
}
