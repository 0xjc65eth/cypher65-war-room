// Atividade de shares (#timeline-panel) e Event stream (#terminal-events-panel).
// Origem no legado: renderTimelineFeed / renderTimelineStats /
// renderTerminalEvents em static/src/39-terminal.js, chamados por render() em
// static/src/39b-dashboard.js com snap.timeline_recent, snap.timeline_last_n e
// snap.event_stats. No backend: services/polling.py (timeline_recent = linhas de
// share_timeline, mais novas primeiro, até 60; timeline_last_n = tuplas
// [ts, tipo, severidade, mensagem, meta] novas deste ciclo; event_stats com as
// contagens do banco db_*). Contas nomeadas não recebem nenhuma dessas chaves.
import type { Snapshot } from '../../api/types';
import { toFiniteNumber } from '../../ui/format';
import { clock, isNamedTenant, isObj } from './common';

export type Severity = 'info' | 'success' | 'warn' | 'error' | 'critical';

export interface TimelineEvent {
  key: string;
  ts: number | null;
  time: string;
  type: string;
  severity: Severity;
  message: string;
}

/** Por que a lista não existe: chave fora do snapshot desta conta ou do backend. */
export type Absence = 'operator' | 'missing' | null;

const SEVERITIES: Severity[] = ['info', 'success', 'warn', 'error', 'critical'];

function severityOf(raw: unknown): Severity {
  const s = String(raw ?? 'info').toLowerCase();
  if (s === 'warning') return 'warn';
  return (SEVERITIES as string[]).includes(s) ? (s as Severity) : 'info';
}

/** Aceita a linha do banco ({ts, event_type, ...}) e a tupla [ts, tipo, sev, msg, meta]. */
export function normalizeEvent(raw: unknown, index: number): TimelineEvent | null {
  let ts: unknown;
  let type: unknown;
  let sev: unknown;
  let msg: unknown;
  let id: unknown;
  if (Array.isArray(raw)) {
    [ts, type] = raw;
    if (raw.length > 3) [sev, msg] = [raw[2], raw[3]];
    else msg = raw[2];
  } else if (isObj(raw)) {
    ({ ts, event_type: type, severity: sev, message: msg, id } = raw);
  } else return null;
  const t = toFiniteNumber(ts, 0);
  return {
    key: `${id ?? t ?? 'x'}-${index}`,
    ts: t != null && t > 0 ? t : null,
    time: clock(ts) ?? '--:--:--',
    type: String(type || 'EVENT'),
    severity: severityOf(sev),
    message: String(msg ?? ''),
  };
}

function listOf(snap: Snapshot | undefined, key: string): { list: unknown[] | null; absence: Absence } {
  const value = snap ? (snap as Snapshot & Record<string, unknown>)[key] : undefined;
  if (Array.isArray(value)) return { list: value, absence: null };
  return { list: null, absence: snap && isNamedTenant(snap) ? 'operator' : 'missing' };
}

/** Mais novos primeiro (a lista do banco já vem assim; a tupla vem em ordem cronológica). */
function newestFirst(list: unknown[]): TimelineEvent[] {
  return list
    .map(normalizeEvent)
    .filter((e): e is TimelineEvent => e != null)
    .sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
}

export interface StatCell {
  key: string;
  label: string;
  value: string | null;
  detail: string;
}

export interface SharesModel {
  absence: Absence;
  events: TimelineEvent[];
  stats: StatCell[];
  badges: StatCell[];
}

const DAY = 86400;

/** Última SHARE_FOUND das últimas 24 h na lista (o mesmo recurso do legado após reinício). */
export function lastShareFromTimeline(events: TimelineEvent[], nowSec: number): number | null {
  let latest: number | null = null;
  for (const e of events) {
    if (e.type !== 'SHARE_FOUND' || e.ts == null) continue;
    const age = nowSec - e.ts;
    if (age < 0 || age > DAY) continue;
    if (latest == null || e.ts > latest) latest = e.ts;
  }
  return latest;
}

export function buildShares(snap: Snapshot | undefined, nowSec: number): SharesModel {
  const { list, absence } = listOf(snap, 'timeline_recent');
  const events = list ? newestFirst(list).slice(0, 80) : [];
  const rawStats = snap ? (snap as Snapshot & Record<string, unknown>).event_stats : undefined;
  const es = isObj(rawStats) ? rawStats : null;
  const why = absence === 'operator' ? 'dado do operador do servidor' : 'estatística ausente no snapshot';
  const count = (v: unknown) => {
    const n = toFiniteNumber(v, 0);
    return n == null ? null : String(Math.round(n));
  };
  const dbCell = (key: string, label: string, field: string): StatCell => {
    const v = es ? count(es[field]) : null;
    return { key, label, value: v, detail: v != null ? 'contagem do banco' : es ? 'contagem do banco indisponível' : why };
  };

  const lastSubmit = es ? toFiniteNumber(es.last_submit_ts, 0) : null;
  const lastTs = lastSubmit && lastSubmit > 0 ? lastSubmit : lastShareFromTimeline(events, nowSec);
  const lastCell: StatCell = {
    key: 'last',
    label: 'Última share',
    value: lastTs ? clock(lastTs) : null,
    detail: lastTs
      ? lastSubmit && lastSubmit > 0
        ? 'sessão atual do servidor'
        : 'da lista de eventos (24 h)'
      : es || list
        ? 'nenhuma share nas últimas 24 h'
        : why,
  };
  // polling.py começa em 0.0 e só calcula com 2+ envios: 0 é marcador, não ritmo medido.
  const rawRate = es ? toFiniteNumber(es.rolling_shares_per_hour, 0) : null;
  const rate = rawRate != null && rawRate > 0 ? rawRate : null;
  return {
    absence,
    events,
    stats: [
      lastCell,
      dbCell('1h', 'Shares 1 h', 'db_shares_last_hour'),
      dbCell('24h', 'Shares 24 h', 'db_shares_last_day'),
      dbCell('bumps', 'Recordes 24 h', 'db_best_diffs_last_day'),
    ],
    badges: [
      { key: 'session', label: 'Shares na sessão', value: es ? count(es.session_share_count) : null, detail: es ? 'desde o início do servidor' : why },
      { key: 'best', label: 'Recordes na sessão', value: es ? count(es.session_best_diff_bumps) : null, detail: es ? 'novos melhores shares' : why },
      {
        key: 'rate',
        label: 'Ritmo',
        value: rate != null ? rate.toFixed(1).replace('.', ',') : null,
        detail: rate != null ? 'shares/h (janela móvel)' : es ? 'menos de 2 shares na janela' : why,
      },
    ],
  };
}

export interface StreamModel {
  absence: Absence;
  /** 'cycle' = só os eventos novos do último ciclo de polling (como o legado). */
  source: 'cycle' | 'recent' | null;
  events: TimelineEvent[];
  total: number;
}

/** Espelho de renderTerminalEvents: timeline_last_n, senão timeline_recent; até 60, mais novos primeiro. */
export function buildStream(snap: Snapshot | undefined): StreamModel {
  const cycle = listOf(snap, 'timeline_last_n');
  if (cycle.list) {
    return { absence: null, source: 'cycle', events: newestFirst(cycle.list).slice(0, 60), total: cycle.list.length };
  }
  const recent = listOf(snap, 'timeline_recent');
  if (recent.list) {
    return { absence: null, source: 'recent', events: newestFirst(recent.list).slice(0, 60), total: recent.list.length };
  }
  return { absence: cycle.absence, source: null, events: [], total: 0 };
}
