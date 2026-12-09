import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { retryUnlessAuth } from './api';
import {
  buildAnalytics,
  buildAudit,
  buildDegradation,
  buildDocs,
  buildErrorRate,
  buildFunnel,
  buildPoolSeries,
  buildSessions,
  docsSectionLabel,
  filterDecisions,
  isoWeek,
  shortDuration,
} from './model';

const val = (kpis: { key: string; value: string | null }[], key: string) => kpis.find((k) => k.key === key)?.value;

describe('retryUnlessAuth', () => {
  it('não repete 401/403, repete outro erro uma vez', () => {
    expect(retryUnlessAuth(0, new ApiError(403))).toBe(false);
    expect(retryUnlessAuth(0, new ApiError(500))).toBe(true);
    expect(retryUnlessAuth(1, new ApiError(500))).toBe(false);
  });
});

describe('buildSessions', () => {
  it('lê só o bloco pool (nunca sessions[])', () => {
    const m = buildSessions({
      count: 1,
      sessions: [{ btc_address: 'nao-exibir', tenant_id: 'x' }],
      pool: { sessions_active: 3, polls_per_sec: 0.25, queue_pending: 0, workers_alive: 4, pool_size: 8, uptime_secs: 7260, stalled: true, auto_exclude_alerts: { total: 2, sweep: 1, panel: 1 } },
    });
    expect(val(m.kpis, 'sessions')).toBe('3');
    expect(val(m.kpis, 'pps')).toBe('0,250');
    expect(val(m.kpis, 'queue')).toBe('0');
    expect(val(m.kpis, 'workers')).toBe('4/8');
    expect(val(m.kpis, 'uptime')).toBe('2,0 h');
    expect(val(m.kpis, 'autoex')).toBe('2');
    expect(m.stalled).toBe(true);
    expect(JSON.stringify(m)).not.toContain('nao-exibir');
  });

  it('pool vazio: tudo null', () => {
    const m = buildSessions({});
    expect(m.kpis.every((k) => k.value === null)).toBe(true);
    expect(m.stalled).toBe(false);
  });
});

describe('buildPoolSeries', () => {
  it('descarta pontos sem horário e mantém buracos como null', () => {
    const s = buildPoolSeries({ points: [{ ts: 100, sessions_active: 2, polls_per_sec: null, queue_pending: 1 }, { ts: null, sessions_active: 9 }] });
    expect(s.ts).toEqual([100]);
    expect(s.sessions).toEqual([2]);
    expect(s.pps).toEqual([null]);
  });
});

describe('buildErrorRate / buildDegradation', () => {
  it('erros: totais, Sentry honesto e tabela recente', () => {
    const m = buildErrorRate({
      total: 5,
      peak_per_hour: 3,
      buckets: [{ ts: 1_800_000_000, errors: 3, modules: [] }],
      recent: [{ module: 'polling', message: 'timeout', count: 2, last_request_id: 'req-1', last_ts: 1_800_000_000 }],
      sentry_enabled: false,
    });
    expect(val(m.kpis, 'total')).toBe('5');
    expect(val(m.kpis, 'sentry')).toBe('desligado (self-host)');
    expect(m.bucketCounts).toEqual([3]);
    expect(m.recent[0]).toMatchObject({ module: 'polling', count: '2', requestId: 'req-1' });
    expect(m.recent[0].last).toMatch(/ UTC$/);
  });

  it('degradação: sustentado > pico > normal > ok', () => {
    expect(buildDegradation({ total: 300, spike: true, sustained: true }).state).toBe('sustained');
    expect(buildDegradation({ total: 150, spike: true }).state).toBe('spike');
    expect(buildDegradation({ total: 2 }).state).toBe('normal');
    expect(buildDegradation({ total: 0 }).state).toBe('ok');
    expect(buildDegradation({}).state).toBeNull();
  });
});

describe('buildFunnel', () => {
  it('perdas por etapa, economia e alerta de concentração', () => {
    const m = buildFunnel({
      funnel: {
        drop_off: [{ from: 'paywall_view', to: 'modal_open', loss_pct: 80 }],
        conversion_rate_pct: 1.5,
        stages: { paywall_view: 100, paid: 2 },
        session_stages: { paywall_view: 40 },
        paywall_by_feature: [{ feature: 'monte_carlo', count: 3 }, { feature: 'history_30d', count: 1 }],
      },
      economics: { ltv_usd: 54, cac_usd: null, ltv_source: 'estimate', cohorts: [] },
      weekly: [{ week: '2026-W49', stages: { paywall_view: 12 }, conversion_rate_pct: 2 }],
      feature_alert: { feature: 'monte_carlo', count: 3, share_pct: 75, min_pct: 50 },
    });
    expect(val(m.drops, 'paywall-modal')).toBe('80,0 %');
    expect(val(m.drops, 'modal-checkout')).toBeNull();
    expect(val(m.drops, 'conv')).toBe('1,5 %');
    expect(val(m.economics, 'ltv')).toBe('US$ 54,00');
    expect(m.economics.find((k) => k.key === 'cac')?.note).toBe('sem dado de gasto');
    expect(m.stages).toEqual([
      { name: 'paywall_view', count: '100', sessions: '40' },
      { name: 'paid', count: '2', sessions: null },
    ]);
    expect(m.features[0]).toEqual({ feature: 'monte_carlo', count: 3, pct: 75 });
    expect(m.featureAlert).toEqual({ feature: 'monte_carlo', sharePct: 75, minPct: 50 });
    expect(m.weekly).toEqual([{ week: '2026-W49', paywall: '12', conv: '2,0 %' }]);
  });
});

describe('buildDocs', () => {
  it('rótulos de seção e % útil só com votos', () => {
    expect(docsSectionLabel('docs-quick_start')).toBe('quick start');
    const m = buildDocs({
      total_votes: 4,
      overall_helpful_pct: 75,
      sections: [{ section_id: 'docs-faq', total: 4, helpful: 3, not_helpful: 1, helpful_pct: 75 }],
      recurring_questions: [{ section_id: 'docs-faq', comment: 'Como exporto?', tenant: 't***' }],
    });
    expect(m.meta).toBe('4 votos · 75,0 % útil');
    expect(m.sections[0]).toMatchObject({ label: 'faq', pct: '75,0 %' });
    expect(m.questions[0]).toMatchObject({ section: 'faq', comment: 'Como exporto?' });
    expect(buildDocs({ total_votes: 0, sections: [] }).meta).toBe('sem votos ainda');
  });
});

describe('buildAnalytics', () => {
  it('mesmo modelo do legado: módulos ordenados, DAU/WAU atuais e saída no boot', () => {
    const m = buildAnalytics({
      days: 30,
      total_events: 40,
      boot_count: 10,
      dau: [{ day: '2026-12-08', users: 2 }, { day: '2026-12-09', users: 3 }],
      wau: [{ week: '2026-W50', users: 5 }],
      module_usage: { painel: 12, carteira: 3 },
      module_time: { painel: { sessions: 4, total_seconds: 600, avg_seconds: 150 } },
      boots_by_day: [{ day: '2026-12-09', boots: 4 }],
      dropoff: { boot_total: 10, boot_without_switch: 4 },
    });
    expect(val(m.kpis, 'dau')).toBe('3');
    expect(val(m.kpis, 'wau')).toBe('5');
    expect(val(m.kpis, 'top')).toBe('painel');
    expect(m.modules[0]).toMatchObject({ name: 'painel', accesses: 12, total: '10 min', avg: '3 min' });
    expect(m.modules[1]).toMatchObject({ name: 'carteira', sessions: 0, avg: '0 s' });
    expect(m.dropoff).toEqual({ withoutSwitch: 4, navigated: 6, total: 10 });
  });

  it('relatório vazio: null, nunca 0 inventado nos KPIs', () => {
    const m = buildAnalytics({});
    expect(m.totalEvents).toBeNull();
    expect(m.kpis.every((k) => k.value === null)).toBe(true);
  });
});

describe('shortDuration / isoWeek', () => {
  it('degraus de duração', () => {
    expect(shortDuration(45)).toBe('45 s');
    expect(shortDuration(600)).toBe('10 min');
    expect(shortDuration(-1)).toBeNull();
  });
  it('semana ISO em UTC; inválido -> null', () => {
    expect(isoWeek(Date.UTC(2026, 11, 9) / 1000)).toBe('2026-W50');
    expect(isoWeek(Date.UTC(2027, 0, 1) / 1000)).toBe('2026-W53');
    expect(isoWeek(0)).toBeNull();
  });
});

describe('buildAudit', () => {
  const data = {
    count: 3,
    decisions: [
      { ts: Date.UTC(2026, 11, 9) / 1000, tenant_id: 'loja-a', rig_id: 'r1', name: 'Rig Um', source: 'pilot', grade: 'F', delivery_pct: 41.5, delivery_after_pct: 92, verdict: 'improved', pilot_flagged: true },
      { ts: 0, tenant_id: '', rig_id: 'r2', source: 'manual', verdict: 'worse' },
    ],
    auto_exclusions: { exclusions: [{ rig_id: 'r3', name: 'Rig Três', grade: 'D', tenant_id: 'default', ts: Date.UTC(2026, 11, 1) / 1000, delivery_pct: 30, samples: 5, cause: 'entrega abaixo do piso' }] },
    auto_exclusion_aggregates: {
      by_tenant: [{ tenant_id: 'default', count: 1, rigs: 1, top_grade: 'D', delivery_avg_pct: 30, pct: 100 }],
      by_rule: [{ grade_floor: 'D', min_samples: 3, count: 1, tenants: 1, delivery_avg_pct: 30, pct: 100 }],
      top_rigs: [],
    },
  };

  it('decisões, filtros, semanas e decisões sem data contadas à parte', () => {
    const m = buildAudit(data);
    expect(m.count).toBe(3);
    expect(m.tenants).toEqual(['default', 'loja-a']);
    expect(m.verdicts).toEqual(['worse', 'improved']);
    expect(m.decisions[0]).toMatchObject({ rig: 'Rig Um', flagged: true, before: '41,5 %', after: '92,0 %', when: '2026-12-09 00:00 UTC' });
    expect(m.decisions[1]).toMatchObject({ tenant: 'default', rig: 'r2', grade: null, before: null, when: null });
    expect(m.weekly).toEqual([{ week: '2026-W50', count: 1 }]);
    expect(m.withoutDate).toBe(1);
    expect(m.exclusions[0]).toMatchObject({ name: 'Rig Três', delivery: '30,0 %', samples: '5', when: '01/12/2026' });
    expect(m.byRule[0]).toMatchObject({ floor: 'D', minSamples: '3' });
    expect(filterDecisions(m.decisions, 'loja-a', '').length).toBe(1);
    expect(filterDecisions(m.decisions, '', 'worse')[0].rigId).toBe('r2');
  });

  it('payload vazio: nada inventado', () => {
    const m = buildAudit({});
    expect(m.count).toBeNull();
    expect(m.decisions).toEqual([]);
    expect(m.weekly).toEqual([]);
  });
});
