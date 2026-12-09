// Formatadores puros. Espelham static/src/10-core-fmt.js e consoleNumber de
// static/src/39b-dashboard.js: valor ausente vira null, nunca 0 inventado.

/** Número finito dentro de [min, max]; aceita string numérica. Qualquer outra coisa -> null. */
export function toFiniteNumber(value: unknown, min = -Infinity, max = Infinity): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

const NUMBER_FORMATS = new Map<number, Intl.NumberFormat>();

/** Número em pt-BR com casas fixas ("4,80", "1.276,0"): a interface é em português. */
export function formatNumber(n: number, digits: number): string {
  let f = NUMBER_FORMATS.get(digits);
  if (!f) {
    f = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    NUMBER_FORMATS.set(digits, f);
  }
  return f.format(n);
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
  return { value: formatNumber(x, x >= 100 ? 1 : 2), unit: HASH_UNITS[i] };
}

/** Timestamp unix em segundos (aceita ms acima de 1e11). <=0 ou inválido -> null. */
export function toUnixSeconds(value: unknown): number | null {
  const n = toFiniteNumber(value);
  if (n === null || n <= 0) return null;
  return n > 1e11 ? n / 1000 : n;
}

const DIFF_UNITS = ['', 'K', 'M', 'G', 'T', 'P', 'E'];
const DIFF_MULT: Record<string, number> = { '': 1, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18 };

/**
 * Dificuldade -> { value, unit } (mesma regra de fmt.diff em
 * static/src/10-core-fmt.js): aceita número ou texto "4.5G"/"1,5 M".
 * Ausente, negativo ou ilegível -> null (o legado mostraria o texto cru).
 */
export function formatDifficulty(raw: unknown): { value: string; unit: string } | null {
  let n: number | null = null;
  if (typeof raw === 'number') n = toFiniteNumber(raw, 0);
  else if (typeof raw === 'string') {
    const m = raw.trim().match(/^([\d.,]+)\s*([a-zA-Z]?)$/);
    const mult = m ? DIFF_MULT[m[2].toUpperCase()] : undefined;
    if (m && mult !== undefined) n = toFiniteNumber(Number.parseFloat(m[1].replace(',', '.')) * mult, 0);
  }
  if (n === null) return null;
  if (n === 0) return { value: '0', unit: '' };
  let x = n;
  let i = 0;
  while (x >= 1000 && i < DIFF_UNITS.length - 1) {
    x /= 1000;
    i++;
  }
  return { value: x.toFixed(x >= 100 ? 0 : 2), unit: DIFF_UNITS[i] };
}

/** Inteiro com milhar separado por espaço fino (U+202F): sem ambiguidade com o ponto decimal. */
export function groupDigits(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}
