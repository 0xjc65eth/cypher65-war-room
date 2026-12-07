export type FreshState = 'live' | 'stale' | 'unknown';

export interface Freshness {
  state: FreshState;
  ageSec: number | null;
}

/** Idade de uma leitura. Sem timestamp válido (null/undefined/0/NaN) o estado é 'unknown'. */
export function freshness(
  observedAtSec: number | null | undefined,
  nowMs: number,
  staleAfterSec = 45,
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
