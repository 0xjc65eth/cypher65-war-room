// Modelos puros do módulo Administração (somente leitura).
// Fontes: GET /api/admin/* de routes/admin_routes.py. Todas passam pelo gate
// _admin_request_allowed (localhost real sem proxy ou X-API-Key do operador):
// fora disso respondem 403. Nenhuma delas grava dados — as únicas escritas são
// CREATE TABLE/INDEX IF NOT EXISTS idempotentes em services/conversion.py e
// services/rental_performance.py. Formatos espelham os renderizadores de
// static/src/47-admin.js. Ausente -> null ("—"), nunca 0 inventado.
import { ApiError } from '../../api/client';
import { formatNumber, toFiniteNumber } from '../../ui/format';

export type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
const num = (v: unknown, min?: number): number | null => toFiniteNumber(v, min);

export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export interface Kpi {
  key: string;
  label: string;
  value: string | null;
  note?: string;
}

export const pct = (v: unknown, digits = 1): string | null => {
  const n = num(v);
  return n == null ? null : `${formatNumber(n, digits)} %`;
};
const int = (v: unknown): string | null => {
  const n = num(v, 0);
  return n == null ? null : formatNumber(n, 0);
};
const usd = (v: unknown): string | null => {
  const n = num(v);
  return n == null ? null : `US$ ${formatNumber(n, 2)}`;
};

/** Duração curta em pt-BR (mesmos degraus de _formatAnalyticsSeconds). */
export function shortDuration(sec: number | null): string | null {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return null;
  if (sec < 60) return `${Math.round(sec)} s`;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  return `${formatNumber(sec / 3600, sec < 36000 ? 1 : 0)} h`;
}

/** Horário unix (s) -> "AAAA-MM-DD HH:MM UTC" (mesmo formato de _fmtAdminTs). */
export function utcStamp(ts: unknown): string | null {
  const n = num(ts, 1);
  if (n == null) return null;
  const d = new Date(n * 1000);
  return Number.isNaN(d.getTime()) ? null : `${d.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

// ── Sessões / pool de polling (/api/admin/sessions) ─────────────────

export interface SessionsModel {
  kpis: Kpi[];
  stalled: boolean;
}

/** Só `count` e `pool` são lidos: `sessions[]` traz endereços de todos os tenants e nunca é exibido. */
export function buildSessions(data: unknown): SessionsModel {
  const pool = obj(obj(data).pool);
  const alive = num(pool.workers_alive, 0);
  const size = num(pool.pool_size, 0);
  const uptime = num(pool.uptime_secs, 0);
  const ax = obj(pool.auto_exclude_alerts);
  const axTotal = num(ax.total, 0);
  return {
    stalled: pool.stalled === true,
    kpis: [
      { key: 'sessions', label: 'Sessões ativas', value: int(pool.sessions_active) },
      { key: 'pps', label: 'Polls/s', value: num(pool.polls_per_sec, 0) == null ? null : formatNumber(num(pool.polls_per_sec, 0)!, 3) },
      { key: 'queue', label: 'Fila', value: int(pool.queue_pending) },
      { key: 'workers', label: 'Workers vivos', value: alive == null ? null : `${formatNumber(alive, 0)}/${size == null ? '?' : formatNumber(size, 0)}` },
      { key: 'uptime', label: 'No ar', value: uptime ? shortDuration(uptime) : null, note: uptime ? undefined : 'pool de polling não iniciado' },
      {
        key: 'autoex',
        label: 'Alertas de auto-exclusão',
        value: axTotal == null ? null : formatNumber(axTotal, 0),
        note: axTotal == null ? undefined : `sweep ${int(ax.sweep) ?? '—'} · painel ${int(ax.panel) ?? '—'}`,
      },
    ],
  };
}

// ── Tendência do pool (/api/admin/pool-metrics) ─────────────────────

export interface Series {
  ts: number[];
  sessions: (number | null)[];
  pps: (number | null)[];
  queue: (number | null)[];
}

export function buildPoolSeries(data: unknown): Series {
  const out: Series = { ts: [], sessions: [], pps: [], queue: [] };
  for (const p of arr(obj(data).points)) {
    const ts = num(p.ts, 1);
    if (ts == null) continue;
    out.ts.push(ts);
    out.sessions.push(num(p.sessions_active, 0));
    out.pps.push(num(p.polls_per_sec, 0));
    out.queue.push(num(p.queue_pending, 0));
  }
  return out;
}

// ── Erros e degradação (/api/admin/error-rate, /degradation-rate) ───

export interface RecentRow {
  key: string;
  module: string;
  message: string;
  count: string;
  requestId: string;
  last: string | null;
}

export interface RateModel {
  kpis: Kpi[];
  bucketTs: number[];
  bucketCounts: number[];
  recent: RecentRow[];
  state: 'sustained' | 'spike' | 'normal' | 'ok' | null;
}

function recentRows(v: unknown): RecentRow[] {
  return arr(v).map((r, i) => ({
    key: `${i}-${str(r.last_request_id)}`,
    module: str(r.module) || '—',
    message: (str(r.message) || '—').slice(0, 160),
    count: int(r.count) ?? '1',
    requestId: str(r.last_request_id) || '—',
    last: utcStamp(r.last_ts),
  }));
}

function buckets(v: unknown): { ts: number[]; counts: number[] } {
  const ts: number[] = [];
  const counts: number[] = [];
  for (const b of arr(v)) {
    const t = num(b.ts, 1);
    const c = num(b.errors ?? b.warnings ?? b.count, 0);
    if (t == null || c == null) continue;
    ts.push(t);
    counts.push(c);
  }
  return { ts, counts };
}

export function buildErrorRate(data: unknown): RateModel {
  const d = obj(data);
  const b = buckets(d.buckets);
  const sentry =
    typeof d.sentry_enabled === 'boolean'
      ? d.sentry_enabled
        ? `${(str(d.sentry_release) || 'ligado').replace('cypher65-war-room@', '')} · ${str(d.sentry_environment) || '?'}`
        : 'desligado (self-host)'
      : null;
  return {
    state: null,
    bucketTs: b.ts,
    bucketCounts: b.counts,
    recent: recentRows(d.recent),
    kpis: [
      { key: 'total', label: 'Erros em 24 h', value: int(d.total) },
      { key: 'peak', label: 'Pico por hora', value: int(d.peak_per_hour) },
      { key: 'sentry', label: 'Sentry', value: sentry },
    ],
  };
}

export function buildDegradation(data: unknown): RateModel {
  const d = obj(data);
  const b = buckets(d.buckets);
  const total = num(d.total, 0);
  const state = d.sustained === true ? 'sustained' : d.spike === true ? 'spike' : total == null ? null : total > 0 ? 'normal' : 'ok';
  const stateText = { sustained: 'SUSTENTADO', spike: 'PICO', normal: 'normal', ok: 'ok' } as const;
  return {
    state,
    bucketTs: b.ts,
    bucketCounts: b.counts,
    recent: recentRows(d.recent),
    kpis: [
      { key: 'total', label: 'Warnings em 24 h', value: int(d.total) },
      { key: 'peak', label: 'Pico por hora', value: int(d.peak_per_hour) },
      { key: 'state', label: 'Estado', value: state ? stateText[state] : null, note: 'pico = ≥ 100/h · sustentado = pico em ≥ 2 horas' },
    ],
  };
}

// ── Funil PRO (/api/admin/conversion) ───────────────────────────────

export interface CohortRow {
  month: string;
  subs: string | null;
  renewals: string | null;
  revenue: string | null;
  ltv: string | null;
  m1: string | null;
  m3: string | null;
  m6: string | null;
  m12: string | null;
}

export interface FunnelModel {
  drops: Kpi[];
  economics: Kpi[];
  ltvReal: boolean;
  stages: { name: string; count: string; sessions: string | null }[];
  features: { feature: string; count: number; pct: number }[];
  featureAlert: { feature: string; sharePct: number; minPct: number } | null;
  cohorts: CohortRow[];
  weekly: { week: string; paywall: string | null; conv: string | null }[];
}

export function buildFunnel(data: unknown): FunnelModel {
  const d = obj(data);
  const funnel = obj(d.funnel);
  const econ = obj(d.economics);
  const drops: Record<string, unknown> = {};
  for (const x of arr(funnel.drop_off)) drops[`${str(x.from)}->${str(x.to)}`] = x.loss_pct;
  const stages = obj(funnel.stages);
  const sStages = obj(funnel.session_stages);
  const featRows = arr(funnel.paywall_by_feature)
    .map((f) => ({ feature: str(f.feature) || 'desconhecida', count: num(f.count, 0) ?? 0 }))
    .sort((a, b) => b.count - a.count);
  const featTotal = featRows.reduce((s, r) => s + r.count, 0);
  const fa = isObj(d.feature_alert) && num(d.feature_alert.share_pct) != null ? d.feature_alert : null;
  const ltvReal = econ.ltv_source === 'cohort_real';
  return {
    drops: [
      { key: 'paywall-modal', label: 'Perda paywall → modal', value: pct(drops['paywall_view->modal_open']) },
      { key: 'modal-checkout', label: 'Perda modal → checkout', value: pct(drops['modal_open->checkout_start']) },
      { key: 'checkout-paid', label: 'Perda checkout → pago', value: pct(drops['checkout_start->paid']) },
      { key: 'conv', label: 'Taxa de conversão', value: pct(funnel.conversion_rate_pct) },
      { key: 'sessions', label: 'Sessões no funil', value: int(funnel.sessions_count) },
      { key: 'session-conv', label: 'Conversão por usuário', value: pct(funnel.session_conversion_rate_pct) },
    ],
    ltvReal,
    economics: [
      { key: 'ltv', label: 'LTV (12 meses)', value: usd(econ.ltv_usd), note: econ.ltv_usd == null ? undefined : ltvReal ? 'coorte real (renovações)' : 'estimativa preço × meses' },
      { key: 'cac', label: 'CAC', value: usd(econ.cac_usd), note: econ.cac_usd == null ? 'sem dado de gasto' : undefined },
      { key: 'ltv-cac', label: 'LTV/CAC', value: num(econ.ltv_cac_ratio) == null ? null : formatNumber(num(econ.ltv_cac_ratio)!, 2) },
      { key: 'payback', label: 'Payback', value: num(econ.payback_months) == null ? null : `${formatNumber(num(econ.payback_months)!, 1)} meses` },
    ],
    stages: Object.keys(stages).map((k) => ({ name: k, count: int(stages[k]) ?? '—', sessions: int(sStages[k]) })),
    features: featRows.map((r) => ({ ...r, pct: featTotal ? Math.round((r.count / featTotal) * 100) : 0 })),
    featureAlert: fa ? { feature: str(fa.feature) || 'desconhecida', sharePct: num(fa.share_pct) ?? 0, minPct: num(fa.min_pct) ?? 50 } : null,
    cohorts: arr(econ.cohorts).map((c) => ({
      month: str(c.cohort_month) || '—',
      subs: int(c.subscriptions),
      renewals: int(c.renewals),
      revenue: usd(c.revenue_usd),
      ltv: usd(c.ltv_usd),
      m1: pct(c.retention_m1_pct),
      m3: pct(c.retention_m3_pct),
      m6: pct(c.retention_m6_pct),
      m12: pct(c.retention_m12_pct),
    })),
    weekly: arr(d.weekly).map((b) => ({ week: str(b.week) || '—', paywall: int(obj(b.stages).paywall_view), conv: pct(b.conversion_rate_pct) })),
  };
}

// ── Feedback da documentação (/api/admin/docs-feedback) ─────────────

/** Mesmo rótulo de docsFeedbackSectionLabel (static/src/40-app-logic.js). */
export function docsSectionLabel(id: unknown): string {
  const s = str(id);
  const m = s.match(/^docs[-_](.+)$/);
  return m ? m[1].replace(/[-_]/g, ' ') : s || '—';
}

export interface DocsModel {
  meta: string;
  sections: { key: string; label: string; total: string; helpful: string; notHelpful: string; pct: string | null }[];
  questions: { key: string; section: string; comment: string; tenant: string }[];
}

export function buildDocs(data: unknown): DocsModel {
  const d = obj(data);
  const votes = num(d.total_votes, 0);
  return {
    meta: votes ? `${formatNumber(votes, 0)} votos · ${pct(d.overall_helpful_pct) ?? '—'} útil` : 'sem votos ainda',
    sections: arr(d.sections).map((s, i) => {
      const total = num(s.total, 0);
      const helpful = num(s.helpful, 0);
      return {
        key: `${i}-${str(s.section_id)}`,
        label: docsSectionLabel(s.section_id),
        total: int(s.total) ?? '—',
        helpful: int(s.helpful) ?? '—',
        notHelpful: int(s.not_helpful) ?? '—',
        pct: total && helpful != null ? pct(Math.round((helpful / total) * 1000) / 10) : null,
      };
    }),
    questions: arr(d.recurring_questions).map((q, i) => ({
      key: String(i),
      section: docsSectionLabel(q.section_id),
      comment: str(q.comment) || '—',
      tenant: str(q.tenant) || '—',
    })),
  };
}

// ── Analytics do beta (/api/admin/analytics) ────────────────────────

export interface AnalyticsModel {
  totalEvents: number | null;
  days: number;
  kpis: Kpi[];
  modules: { name: string; accesses: number; sessions: number; total: string | null; avg: string | null; avgSec: number }[];
  boots: { day: string; boots: number }[];
  dropoff: { navigated: number; withoutSwitch: number; total: number };
}

const safeCount = (v: unknown): number => num(v, 0) ?? 0;

/** Mesmo modelo de buildAdminAnalyticsModel (static/src/47-admin.js). */
export function buildAnalytics(data: unknown): AnalyticsModel {
  const r = obj(data);
  const usage = obj(r.module_usage);
  const timing = obj(r.module_time);
  const names = Array.from(new Set([...Object.keys(usage), ...Object.keys(timing)]));
  const modules = names
    .map((name) => {
      const t = obj(timing[name]);
      const avgSec = safeCount(t.avg_seconds);
      return {
        name,
        accesses: safeCount(usage[name]),
        sessions: safeCount(t.sessions),
        totalSec: safeCount(t.total_seconds),
        avgSec,
      };
    })
    .sort((a, b) => b.accesses - a.accesses || b.totalSec - a.totalSec || a.name.localeCompare(b.name))
    .map((m) => ({ name: m.name, accesses: m.accesses, sessions: m.sessions, total: shortDuration(m.totalSec), avg: shortDuration(m.avgSec), avgSec: m.avgSec }));
  const boots = arr(r.boots_by_day)
    .map((p) => ({ day: str(p.day), boots: safeCount(p.boots) }))
    .filter((p) => p.day);
  const dau = arr(r.dau);
  const wau = arr(r.wau);
  const drop = obj(r.dropoff);
  const bootTotal = safeCount(drop.boot_total ?? r.boot_count);
  const withoutSwitch = Math.min(bootTotal, safeCount(drop.boot_without_switch));
  const hasReport = Object.keys(r).length > 0;
  return {
    totalEvents: hasReport ? safeCount(r.total_events) : null,
    days: num(r.days, 1) ?? 30,
    modules,
    boots,
    dropoff: { withoutSwitch, navigated: Math.max(0, bootTotal - withoutSwitch), total: bootTotal },
    kpis: [
      { key: 'boots', label: 'Boots', value: hasReport ? formatNumber(safeCount(r.boot_count), 0) : null },
      { key: 'dau', label: 'DAU atual', value: dau.length ? formatNumber(safeCount(dau[dau.length - 1].users), 0) : null, note: dau.length ? undefined : 'sem dias no período' },
      { key: 'wau', label: 'WAU atual', value: wau.length ? formatNumber(safeCount(wau[wau.length - 1].users), 0) : null, note: wau.length ? undefined : 'sem semanas no período' },
      { key: 'modules', label: 'Módulos ativos', value: hasReport ? String(modules.length) : null },
      { key: 'top', label: 'Mais usado', value: modules[0]?.name ?? null, note: modules.length ? undefined : 'sem navegação por módulos' },
    ],
  };
}

// ── Auditoria de recomendações aceitas (/api/admin/rentals/accepted-recos) ──

const VERDICT_TEXT: Record<string, string> = {
  improved: 'MELHOROU',
  worse: 'PIOROU',
  same: 'IGUAL',
  avoided: 'EVITADO',
  revoked: 'REVOGADO',
  no_before: 'SEM ANTES',
};
export const VERDICT_ORDER = ['worse', 'improved', 'same', 'avoided', 'revoked', 'no_before'];

export const verdictLabel = (v: string): string => VERDICT_TEXT[v] ?? (v || 'desconhecido').toUpperCase();

export interface Decision {
  key: string;
  when: string | null;
  tenant: string;
  rig: string;
  rigId: string;
  flagged: boolean;
  source: string;
  grade: string | null;
  before: string | null;
  after: string | null;
  verdict: string;
}

export interface AuditModel {
  count: number | null;
  decisions: Decision[];
  tenants: string[];
  verdicts: string[];
  weekly: { week: string; count: number }[];
  withoutDate: number;
  exclusions: { key: string; name: string; grade: string | null; tenant: string; when: string | null; delivery: string | null; samples: string | null; cause: string }[];
  byTenant: { key: string; tenant: string; count: string; rigs: string; grade: string | null; delivery: string | null }[];
  byRule: { key: string; floor: string; minSamples: string; count: string; tenants: string; delivery: string | null }[];
  topRigs: { key: string; name: string; tenants: string; tenantCount: string; total: string; last: string | null }[];
}

/** Semana ISO (UTC) "AAAA-Www" de um unix s; inválido -> null (mesma regra de adminAuditIsoWeekKey). */
export function isoWeek(ts: unknown): string | null {
  const n = num(ts, 1);
  if (n == null) return null;
  const d = new Date(n * 1000);
  if (Number.isNaN(d.getTime())) return null;
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export function buildAudit(data: unknown): AuditModel {
  const d = obj(data);
  const raw = arr(d.decisions);
  const decisions: Decision[] = raw.map((x, i) => ({
    key: `${i}-${str(x.rig_id)}-${str(x.ts)}`,
    when: utcStamp(x.ts),
    tenant: str(x.tenant_id) || 'default',
    rig: str(x.name) || str(x.rig_id) || '—',
    rigId: str(x.rig_id),
    flagged: x.pilot_flagged === true,
    source: str(x.source) || 'desconhecida',
    grade: str(x.grade) || null,
    before: pct(x.delivery_pct),
    after: pct(x.delivery_after_pct),
    verdict: str(x.verdict) || 'unknown',
  }));
  const tenants = Array.from(new Set(decisions.map((x) => x.tenant))).sort((a, b) => (a === 'default' ? -1 : b === 'default' ? 1 : a.localeCompare(b)));
  const seen = new Set(decisions.map((x) => x.verdict));
  const verdicts = [...VERDICT_ORDER.filter((v) => seen.has(v)), ...[...seen].filter((v) => !VERDICT_ORDER.includes(v)).sort()];
  const weeks: Record<string, number> = {};
  let withoutDate = 0;
  for (const x of raw) {
    const k = isoWeek(x.ts);
    if (!k) withoutDate += 1;
    else weeks[k] = (weeks[k] ?? 0) + 1;
  }
  const ex = obj(d.auto_exclusions);
  const agg = obj(d.auto_exclusion_aggregates);
  const day = (ts: unknown) => {
    const n = num(ts, 1);
    return n == null ? null : new Date(n * 1000).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
  };
  return {
    count: num(d.count, 0),
    decisions,
    tenants,
    verdicts,
    weekly: Object.keys(weeks)
      .sort()
      .map((week) => ({ week, count: weeks[week] })),
    withoutDate,
    exclusions: arr(ex.exclusions).map((x, i) => ({
      key: `${i}-${str(x.rig_id)}`,
      name: str(x.name) || str(x.rig_id) || '—',
      grade: str(x.grade) || null,
      tenant: str(x.tenant_id) || 'default',
      when: day(x.ts),
      delivery: pct(x.delivery_pct),
      samples: int(x.samples),
      cause: str(x.cause) || 'sub-entrega',
    })),
    byTenant: arr(agg.by_tenant).map((t, i) => ({
      key: `${i}-${str(t.tenant_id)}`,
      tenant: str(t.tenant_id) || 'default',
      count: int(t.count) ?? '—',
      rigs: int(t.rigs) ?? '—',
      grade: str(t.top_grade) || null,
      delivery: pct(t.delivery_avg_pct),
    })),
    byRule: arr(agg.by_rule).map((r, i) => ({
      key: String(i),
      floor: str(r.grade_floor) || '—',
      minSamples: int(r.min_samples) ?? '—',
      count: int(r.count) ?? '—',
      tenants: int(r.tenants) ?? '—',
      delivery: pct(r.delivery_avg_pct),
    })),
    topRigs: arr(agg.top_rigs).map((r, i) => ({
      key: `${i}-${str(r.rig_id)}`,
      name: str(r.name) || str(r.rig_id) || '—',
      tenants: (Array.isArray(r.tenants) ? r.tenants.map(str) : []).join(' · ') || '—',
      tenantCount: int(r.tenant_count) ?? '—',
      total: int(r.total_count) ?? '—',
      last: day(r.last_ts),
    })),
  };
}

export function filterDecisions(rows: Decision[], tenant: string, verdict: string): Decision[] {
  return rows.filter((d) => (!tenant || d.tenant === tenant) && (!verdict || d.verdict === verdict));
}
