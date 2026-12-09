// Utilidades puras compartilhadas pelas seções de Eventos (somente leitura).
import type { Snapshot } from '../../api/types';
import { isAuthError } from '../../alerts/api';
import { toFiniteNumber } from '../../ui/format';

export type SourceState = 'loading' | 'auth' | 'error' | 'ready';

/** Estado de uma fonte: dado anterior vale mais que um erro de refetch. */
export function sourceState(data: unknown, error: unknown): SourceState {
  if (data != null) return 'ready';
  if (error == null) return 'loading';
  return isAuthError(error) ? 'auth' : 'error';
}

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Conta nomeada (não operador): routes/dashboard_routes.py filtra o snapshot
 * para PUBLIC_SNAPSHOT_KEYS e marca data_scope/tenant_scope. Chave ausente
 * nesse caso = dado do operador, não lista vazia.
 */
export function isNamedTenant(snap: Snapshot | undefined): boolean {
  if (!snap) return false;
  const s = snap as Snapshot & Record<string, unknown>;
  return (typeof s.data_scope === 'string' && s.data_scope !== '') || (typeof s.tenant_scope === 'string' && s.tenant_scope !== '');
}

/** Hora local HH:MM:SS de um unix em segundos (aceita ms); inválido -> null. */
export function clock(tsSec: unknown): string | null {
  let n = toFiniteNumber(tsSec);
  if (n == null || n <= 0) return null;
  if (n > 1e11) n /= 1000;
  const d = new Date(n * 1000);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Segundos em texto curto pt-BR ("3 min", "2 h 5 min", "4 d"). Mesma ideia de fmt.secsToHuman. */
export function humanSecs(sec: unknown): string | null {
  const s = toFiniteNumber(sec, 0);
  if (s == null) return null;
  if (s < 60) return `${Math.floor(s)} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  if (s < 86400 * 365) return `${Math.floor(s / 86400)} d`;
  return `${(s / (86400 * 365)).toFixed(1).replace('.', ',')} anos`;
}

/** Dificuldade em texto ("4.5G", "1,5 M") ou número -> número; ilegível -> null (parseBestDiff do legado). */
export function parseDiff(raw: unknown): number | null {
  if (typeof raw === 'number') return toFiniteNumber(raw, 0);
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const str = raw.trim();
  const m = str.match(/^([\d.,]+)\s*([a-zA-Z]*)$/);
  if (!m) return null;
  const base = Number.parseFloat(m[1].replace(/,/g, ''));
  const mult: Record<string, number> = { '': 1, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18 };
  const k = mult[m[2].toUpperCase()];
  if (k === undefined || !Number.isFinite(base)) return null;
  return base * k;
}
