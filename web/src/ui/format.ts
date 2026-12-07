// Formatadores puros. Espelham static/src/10-core-fmt.js e consoleNumber de
// static/src/39b-dashboard.js: valor ausente vira null, nunca 0 inventado.

/** Número finito dentro de [min, max]; aceita string numérica. Qualquer outra coisa -> null. */
export function toFiniteNumber(value: unknown, min = -Infinity, max = Infinity): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

const HASH_UNITS = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s', 'PH/s', 'EH/s'];

/** H/s -> { value, unit } em passos de 1000 (mesma regra de fmt.hashrate). */
export function formatHashrate(hs: unknown): { value: string; unit: string } | null {
  const n = toFiniteNumber(hs, 0);
  if (n === null) return null;
  let x = n;
  let i = 0;
  while (x >= 1000 && i < HASH_UNITS.length - 1) {
    x /= 1000;
    i++;
  }
  return { value: x.toFixed(x >= 100 ? 1 : 2), unit: HASH_UNITS[i] };
}

/** Timestamp unix em segundos (aceita ms acima de 1e11). <=0 ou inválido -> null. */
export function toUnixSeconds(value: unknown): number | null {
  const n = toFiniteNumber(value);
  if (n === null || n <= 0) return null;
  return n > 1e11 ? n / 1000 : n;
}
