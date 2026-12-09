// Modelo puro dos alertas (routes/alerts_routes.py).
// GET /api/alerts          -> { alerts: ActiveAlert[] }  só linhas active=1; params severity, limit.
// GET /api/alerts/history  -> { history: HistoryEntry[] } outra tabela: sem message/category.
// Nada aqui inventa valor: ausente vira null e a UI escreve "—".
import { formatAge } from '../telemetry/freshness';
import { toUnixSeconds } from '../ui/format';

export interface ActiveAlert {
  id: number;
  ts?: number | null;
  severity?: string | null;
  category?: string | null;
  message?: string | null;
  device_id?: string | null;
  alert_type?: string | null;
  is_acknowledged?: boolean;
  is_active?: boolean;
  meta?: Record<string, unknown> | null;
}

export interface HistoryEntry {
  id: number;
  ts?: number | null;
  alert_type?: string | null;
  device_id?: string | null;
  severity?: string | null;
  action_taken?: string | null;
}

export type SeverityKey = 'crit' | 'warn' | 'info' | 'gold' | 'ok' | 'other';

export interface SeverityInfo {
  key: SeverityKey;
  /** Texto exibido (o estado é sempre escrito, nunca só cor). */
  label: string;
}

const SEVERITY: Record<string, SeverityInfo> = {
  CRIT: { key: 'crit', label: 'CRÍTICO' },
  CRITICAL: { key: 'crit', label: 'CRÍTICO' },
  WARN: { key: 'warn', label: 'ATENÇÃO' },
  WARNING: { key: 'warn', label: 'ATENÇÃO' },
  INFO: { key: 'info', label: 'INFO' },
  GOLD: { key: 'gold', label: 'GOLD' },
  SUCCESS: { key: 'ok', label: 'OK' },
};

/** Severidade do backend -> chave de cor + texto. Desconhecida: texto cru, cor neutra. */
export function severityInfo(raw: unknown): SeverityInfo {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return { key: 'other', label: '—' };
  return SEVERITY[s.toUpperCase()] ?? { key: 'other', label: s.toUpperCase() };
}

/** Ordem do filtro de severidade (chaves, não strings do backend: CRIT e CRITICAL são uma só). */
export const SEVERITY_FILTERS: { key: SeverityKey; label: string }[] = [
  { key: 'crit', label: 'Crítico' },
  { key: 'warn', label: 'Atenção' },
  { key: 'info', label: 'Info' },
  { key: 'gold', label: 'Gold' },
  { key: 'ok', label: 'OK' },
  { key: 'other', label: 'Outras' },
];

/** "2026-12-08 21:29:15 UTC"; sem horário válido -> null. */
export function utcTimestamp(ts: unknown): string | null {
  const sec = toUnixSeconds(ts);
  if (sec == null) return null;
  return `${new Date(sec * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

/**
 * Idade de um alerta. Não usa freshness(): um alerta de 2 h não está
 * "desatualizado", só é antigo. Futuro além de 5 min -> idade desconhecida.
 */
export function alertAge(ts: unknown, nowMs: number): string {
  const sec = toUnixSeconds(ts);
  if (sec == null || sec - nowMs / 1000 > 300) return formatAge(null);
  return formatAge(Math.max(0, nowMs / 1000 - sec));
}

export function deviceLabel(id: unknown): string | null {
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

export interface Filters {
  severity: SeverityKey | 'all';
  device: string | 'all';
}

export const NO_DEVICE = '__sem_dispositivo__';

/** Aplica severidade e dispositivo no cliente (o backend não filtra por dispositivo em /api/alerts). */
export function applyFilters<T extends { severity?: string | null; device_id?: string | null }>(
  rows: T[],
  f: Filters,
): T[] {
  return rows.filter((r) => {
    if (f.severity !== 'all' && severityInfo(r.severity).key !== f.severity) return false;
    if (f.device !== 'all') {
      const d = deviceLabel(r.device_id);
      if (f.device === NO_DEVICE ? d != null : d !== f.device) return false;
    }
    return true;
  });
}

/** Dispositivos presentes nas linhas, em ordem alfabética; `hasNone` se alguma linha não tem dispositivo. */
export function deviceOptions(rows: { device_id?: string | null }[]): { devices: string[]; hasNone: boolean } {
  const set = new Set<string>();
  let hasNone = false;
  for (const r of rows) {
    const d = deviceLabel(r.device_id);
    if (d) set.add(d);
    else hasNone = true;
  }
  return { devices: [...set].sort((a, b) => a.localeCompare(b)), hasNone };
}

/** Mais recente primeiro; sem horário vai para o fim. */
export function sortNewest<T extends { ts?: number | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (toUnixSeconds(b.ts) ?? -1) - (toUnixSeconds(a.ts) ?? -1));
}

/** Contagem por severidade (para o resumo escrito). */
export function countBySeverity(rows: { severity?: string | null }[]): Record<SeverityKey, number> {
  const c: Record<SeverityKey, number> = { crit: 0, warn: 0, info: 0, gold: 0, ok: 0, other: 0 };
  for (const r of rows) c[severityInfo(r.severity).key]++;
  return c;
}
