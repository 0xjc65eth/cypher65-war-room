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

/** Bloco gênese do Bitcoin (unix s). Antes disso nenhum timestamp é plausível. */
export const GENESIS_TS = 1231006505;

/**
 * Tolerância para relógio adiantado. Além disso o timestamp não é confiável
 * (ms passado como s, relógio errado) e a idade vira desconhecida — o legado
 * (consoleAge em static/src/39b-dashboard.js) também trata futuro como
 * desconhecido; aqui toleramos 5 min de deriva entre servidor e navegador.
 */
export const MAX_FUTURE_SKEW_SEC = 300;

/**
 * Idade de uma leitura. Sem timestamp válido (null/undefined/0/NaN, anterior
 * ao gênese ou mais de 300 s no futuro) o estado é 'unknown'.
 */
export function freshness(
  observedAtSec: number | null | undefined,
  nowMs: number,
  staleAfterSec = STALE_AFTER_SEC,
): Freshness {
  if (
    observedAtSec == null ||
    !Number.isFinite(observedAtSec) ||
    observedAtSec < GENESIS_TS ||
    observedAtSec - nowMs / 1000 > MAX_FUTURE_SKEW_SEC
  ) {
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
