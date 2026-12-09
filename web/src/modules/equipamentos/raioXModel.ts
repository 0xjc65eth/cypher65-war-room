// Modelo do "Raio-X" (somente leitura). Origem no legado:
// templates/dashboard.html#raio-x e renderMinersXRay em
// static/src/39b-dashboard.js. Fonte: snapshot.all_workers (workers que a pool
// informa). Diferença deliberada do legado: hashrate ausente NÃO vira 0 nem
// "OFFLINE"; fica "—" com "sem hashrate informado".
import type { Snapshot } from '../../api/types';
import { observedWorkers, workerSourceStale } from '../../shell/status';
import { formatDifficulty, formatHashrate, formatNumber, toFiniteNumber, toUnixSeconds } from '../../ui/format';
import { firstText, firstValue, flagged, isObj } from './common';

export type XRayState = 'online' | 'offline' | 'nodata';

export const XRAY_STATE_LABEL: Record<XRayState, string> = {
  online: 'ONLINE',
  offline: 'SEM HASHRATE',
  nodata: 'SEM DADO',
};

export interface XRayRow {
  key: string;
  name: string;
  state: XRayState;
  hashrateHs: number | null;
  hashrate: string | null;
  best: string | null;
  temperature: string | null;
  efficiency: string | null;
  uptime: string | null;
  lastShareAtSec: number | null;
}

export interface XRayModel {
  rows: XRayRow[];
  online: number;
  /** Soma só do que foi informado; null quando nenhum worker informou hashrate. */
  totalHashrate: string | null;
  /** Workers sem hashrate informado (não entram na soma). */
  unknownHashrate: number;
  emptyReason: string | null;
  observedAtSec: number | null;
  forceStale: boolean;
}

function fmtHash(hs: number | null): string | null {
  const f = formatHashrate(hs);
  return f ? `${f.value} ${f.unit}` : null;
}

function uptimeText(v: unknown): string | null {
  if (typeof v === 'string' && v.trim()) return v.trim();
  const n = toFiniteNumber(v, 0);
  if (n === null) return null;
  const d = Math.floor(n / 86400);
  const h = Math.floor((n % 86400) / 3600);
  const m = Math.floor((n % 3600) / 60);
  return d > 0 ? `${d} d ${h} h` : h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export function buildRaioX(snap: Snapshot | undefined, lastKnown: boolean): XRayModel {
  const empty = (emptyReason: string): XRayModel => ({
    rows: [],
    online: 0,
    totalHashrate: null,
    unknownHashrate: 0,
    emptyReason,
    observedAtSec: snap ? toFiniteNumber(snap.ts) : null,
    forceStale: false,
  });
  if (!snap) return empty(lastKnown ? 'Sem conexão com o servidor: nenhum snapshot recebido.' : 'Aguardando o primeiro snapshot…');
  if (!Array.isArray(snap.all_workers) && snap.tenant_scope) {
    return empty('Conta nomeada: a lista de workers da pool pertence ao operador e fica fora do escopo desta conta.');
  }
  const list = Array.isArray(snap.all_workers) ? snap.all_workers.filter(isObj) : [];
  if (!list.length) return empty(`${observedWorkers(snap).reason ?? 'a pool não listou workers neste snapshot'}.`);

  let online = 0;
  let total = 0;
  let known = 0;
  const rows = list.map((w, i): XRayRow => {
    const hs = toFiniteNumber(firstValue(w, ['hashrate', 'hashrate1m', 'hashrate1h', 'hr']), 0);
    const state: XRayState = hs === null ? 'nodata' : hs > 0 ? 'online' : 'offline';
    if (hs !== null) {
      known += 1;
      total += hs;
    }
    if (state === 'online') online += 1;
    const best = formatDifficulty(firstValue(w, ['bestDifficulty', 'best_diff', 'bestShare', 'best_share']));
    const temp = toFiniteNumber(firstValue(w, ['temperature', 'temp', 'temp_pcb', 'temp_chip']), -40, 150);
    const eff = toFiniteNumber(firstValue(w, ['efficiency', 'eff']), 0);
    const name = firstText(w, ['name', 'worker', 'workername', 'id']) ?? 'worker sem nome';
    return {
      key: `${name}#${i}`,
      name,
      state,
      hashrateHs: hs,
      hashrate: fmtHash(hs),
      best: best ? `${best.value}${best.unit ? ` ${best.unit}` : ''}` : null,
      temperature: temp === null ? null : `${formatNumber(temp, 1)} °C`,
      efficiency: eff === null ? null : `${formatNumber(eff, 1)} J/TH`,
      uptime: uptimeText(firstValue(w, ['uptime', 'up_time', 'uptimeSeconds', 'runtime'])),
      lastShareAtSec: toUnixSeconds(firstValue(w, ['lastSubmission', 'last_submission', 'last_share', 'lastShare'])),
    };
  });
  return {
    rows,
    online,
    totalHashrate: known ? fmtHash(total) : null,
    unknownHashrate: list.length - known,
    emptyReason: null,
    observedAtSec: toFiniteNumber(snap.ts),
    forceStale: flagged(snap.pool) || workerSourceStale(snap),
  };
}
