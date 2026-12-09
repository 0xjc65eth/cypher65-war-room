// Leitura defensiva do /api/snapshot para o módulo Análise.
// Campos fora de web/src/api/types.ts chegam como unknown e são estreitados
// aqui. Fonte do formato: services/polling.py (_do_poll -> latest_snapshot),
// services/snapshot_assembly.py (_build_snapshot), services/poll_compute.py,
// services/snapshot_enrichment.py (command_center) e
// routes/dashboard_routes.py (api_snapshot: tenants nomeados só recebem
// PUBLIC_SNAPSHOT_KEYS). Ausente -> null, nunca 0 inventado.
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { formatNumber, toFiniteNumber } from '../../ui/format';

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const obj = (v: unknown): Obj => (isObj(v) ? v : {});
export const num = (v: unknown, min?: number): number | null => toFiniteNumber(v, min);
export const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

/** Snapshot visto como dicionário: só para ler campos fora do tipo compartilhado. */
export const raw = (snap: Snapshot): Obj => snap as unknown as Obj;

/** Uma leitura de seção (vira um <Reading/>). */
export interface Item {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  note?: string;
  /** A fonte marcou o dado como reserva/cache. */
  forceStale?: boolean;
}

export type SnapStatus = 'loading' | 'auth' | 'error' | 'ok';

export function isAuthFailure(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

/** Estado da fonte. Com dado em mãos o erro de um refetch não apaga a tela. */
export function snapStatus(data: Snapshot | undefined, error: unknown): SnapStatus {
  if (data) return 'ok';
  if (error == null) return 'loading';
  return isAuthFailure(error) ? 'auth' : 'error';
}

/** Snapshot de tenant nomeado (resposta filtrada para PUBLIC_SNAPSHOT_KEYS). */
export function isTenantScoped(snap: Snapshot): boolean {
  return Boolean(snap.tenant_scope) || Boolean(snap.data_scope);
}

/** O campo do operador foi retirado pelo escopo do tenant (não é "vazio"). */
export function scopedOut(snap: Snapshot, key: string): boolean {
  return isTenantScoped(snap) && !(key in raw(snap));
}

export const flagged = (v: unknown): boolean => isObj(v) && (v.stale === true || v._stale === true);

/** Mesmo corte de fmt.shortAddr (static/src/10-core-fmt.js). */
export function shortAddr(a: unknown): string {
  const s = str(a);
  if (!s) return '';
  return s.length <= 16 ? s : `${s.slice(0, 10)}…${s.slice(-6)}`;
}

/** Segundos -> texto curto pt-BR (mesmos degraus de fmt.secsToHuman). */
export function secsToHuman(sec: number | null): string | null {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return null;
  if (sec < 60) return `${formatNumber(sec, 1)} s`;
  const min = sec / 60;
  if (min < 60) return `${formatNumber(min, 1)} min`;
  const h = min / 60;
  if (h < 24) return `${formatNumber(h, 1)} h`;
  const d = h / 24;
  if (d < 365) return `${formatNumber(d, 1)} dias`;
  return `${formatNumber(d / 365, 2)} anos`;
}

/** Porcentagem com casas suficientes para valores minúsculos (ex.: 0,000001 %). */
export function formatPct(n: number | null, digits: number): string | null {
  return n == null ? null : formatNumber(n, digits);
}

export function intText(n: number | null): string | null {
  return n == null ? null : formatNumber(Math.round(n), 0);
}
