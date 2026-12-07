export type FreshState = 'live' | 'stale' | 'unknown';

export interface Freshness {
  state: FreshState;
  ageSec: number | null;
}

/**
 * Limite de "desatualizado" em segundos. Igual ao painel legado
 * (static/src/39b-dashboard.js:229, `snapshotAge > 150`): o v3 não pode marcar
 * desatualizado onde o painel atual não marca.
 */
export const STALE_AFTER_SEC = 150;

/** Idade de uma leitura. Sem timestamp válido (null/undefined/0/NaN) o estado é 'unknown'. */
export function freshness(
  observedAtSec: number | null | undefined,
  nowMs: number,
  staleAfterSec = STALE_AFTER_SEC,
): Freshness {
  if (observedAtSec == null || !Number.isFinite(observedAtSec) || observedAtSec <= 0) {
    return { state: 'unknown', ageSec: null };
  }
  const ageSec = Math.max(0, Math.floor(nowMs / 1000 - observedAtSec));
  return { state: ageSec > staleAfterSec ? 'stale' : 'live', ageSec };
}

export function formatAge(ageSec: number | null): string {
  if (ageSec == null) return 'idade desconhecida';
  if (ageSec < 1) return 'agora';
  if (ageSec < 60) return `há ${Math.floor(ageSec)} s`;
  if (ageSec < 3600) return `há ${Math.floor(ageSec / 60)} min`;
  return `há ${Math.floor(ageSec / 3600)} h`;
}
