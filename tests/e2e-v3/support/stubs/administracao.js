// Dados de teste apenas (Administração, E2E v3). Formatos copiados das rotas
// Flask reais em routes/admin_routes.py:
// - /api/admin/sessions: api_admin_sessions (count, sessions, pool de
//   services/user_polling.py PollWorkerPool.stats + auto_exclude_alerts).
//   `sessions` vai vazio: o v3 nunca exibe endereços de tenants;
// - /api/admin/pool-metrics: api_admin_pool_metrics (services/pool_metrics.py);
// - /api/admin/error-rate e /degradation-rate: services/error_tracker.py
//   fetch_error_rate / fetch_degradation_rate (+ sentry_*);
// - /api/admin/conversion: api_admin_conversion (services/conversion.py);
// - /api/admin/docs-feedback: services/doc_feedback.py doc_feedback_summary;
// - /api/admin/analytics: services/beta_analytics.py get_report;
// - /api/admin/rentals/accepted-recos: services/rental_performance.py
//   compute_admin_accepted_recos + auto_exclusions + aggregates.
const now = () => Math.floor(Date.now() / 1000);

export default {
  '/api/admin/sessions': () => ({
    status: 200,
    body: {
      count: 0,
      sessions: [],
      pool: {
        started: true,
        pool_size: 8,
        workers_alive: 4,
        sessions_active: 3,
        scheduled: 3,
        queue_pending: 0,
        total_polls: 1200,
        total_errors: 2,
        polls_per_sec: 0.25,
        uptime_secs: 7260,
        last_poll_ts: now() - 5,
        stalled: false,
        auto_exclude_alerts: { total: 2, sweep: 1, panel: 1 },
      },
    },
  }),
  '/api/admin/pool-metrics': () => {
    const t = now();
    return {
      status: 200,
      body: {
        hours: 24,
        count: 3,
        points: [
          { ts: t - 180, sessions_active: 2, polls_per_sec: 0.2, queue_pending: 0, total_polls: 1100 },
          { ts: t - 120, sessions_active: 3, polls_per_sec: 0.25, queue_pending: 1, total_polls: 1150 },
          { ts: t - 60, sessions_active: 3, polls_per_sec: 0.3, queue_pending: 0, total_polls: 1200 },
        ],
      },
    };
  },
  '/api/admin/error-rate': () => {
    const hour = Math.floor(now() / 3600) * 3600;
    return {
      status: 200,
      body: {
        hours: 24,
        total: 5,
        peak_per_hour: 3,
        buckets: [
          { ts: hour - 3600, errors: 2, modules: [{ module: 'polling', count: 2 }] },
          { ts: hour, errors: 3, modules: [{ module: 'polling', count: 3 }] },
        ],
        top_modules: [{ module: 'polling', count: 5 }],
        recent: [{ hour_ts: hour, module: 'polling', func: 'poll', message: 'timeout na pool de teste', level: 'ERROR', count: 3, last_ts: now() - 120, last_request_id: 'req-teste-1' }],
        sentry_enabled: false,
        sentry_release: '',
        sentry_environment: 'test',
      },
    };
  },
  '/api/admin/degradation-rate': {
    hours: 24,
    total: 0,
    peak_per_hour: 0,
    buckets: [],
    top_modules: [],
    recent: [],
    spike: false,
    sustained: false,
    total_since_boot: 0,
  },
  '/api/admin/conversion': {
    funnel: {
      stages: { paywall_view: 100, modal_open: 20, checkout_start: 4, paid: 2 },
      session_stages: { paywall_view: 40 },
      drop_off: [
        { from: 'paywall_view', to: 'modal_open', loss_pct: 80 },
        { from: 'modal_open', to: 'checkout_start', loss_pct: 80 },
        { from: 'checkout_start', to: 'paid', loss_pct: 50 },
      ],
      conversion_rate_pct: 2,
      sessions_count: 40,
      session_conversion_rate_pct: 5,
      paid_count: 2,
      paywall_by_feature: [
        { feature: 'monte_carlo', count: 75 },
        { feature: 'history_30d', count: 25 },
      ],
    },
    economics: { ltv_usd: 54, cac_usd: null, ltv_cac_ratio: null, payback_months: null, ltv_source: 'estimate', cohorts: [] },
    days: 30,
    weekly: [{ week: '2026-W49', stages: { paywall_view: 12 }, conversion_rate_pct: 2 }],
    feature_alert: { feature: 'monte_carlo', count: 75, share_pct: 75, min_pct: 50 },
  },
  '/api/admin/docs-feedback': {
    total_votes: 4,
    sections_with_feedback: 1,
    overall_helpful_pct: 75,
    sections: [{ section_id: 'docs-faq', total: 4, helpful: 3, not_helpful: 1, updated_at: 1, helpful_pct: 75 }],
    recurring_questions: [{ section_id: 'docs-faq', tenant: 't***', comment: 'Como exporto o histórico?', ts: 1 }],
  },
  '/api/admin/analytics': {
    days: 30,
    total_events: 40,
    unique_tenants: 2,
    boot_count: 10,
    module_switch_count: 15,
    dau: [{ day: '2026-12-08', users: 2 }, { day: '2026-12-09', users: 3 }],
    wau: [{ week: '2026-W50', users: 5 }],
    module_usage: { painel: 12, carteira: 3 },
    module_time: { painel: { sessions: 4, total_seconds: 600, avg_seconds: 150 } },
    boots_by_day: [{ day: '2026-12-09', boots: 4 }],
    dropoff: { boot_total: 10, boot_without_switch: 4 },
  },
  '/api/admin/rentals/accepted-recos': () => {
    const t = now();
    return {
      status: 200,
      body: {
        count: 2,
        by_source: { pilot: 1, manual: 1 },
        by_verdict: { improved: 1, worse: 1 },
        by_tenant: [],
        pilot_flagged: 1,
        avg_delivery_before: 41.5,
        avg_delivery_after: 92,
        days: null,
        decisions: [
          { ts: t - 86400, tenant_id: 'loja-teste', rig_id: 'rig-teste-1', name: 'Rig de teste 1', source: 'pilot', grade: 'F', delivery_pct: 41.5, delivery_after_pct: 92, verdict: 'improved', pilot_flagged: true },
          { ts: t - 172800, tenant_id: 'default', rig_id: 'rig-teste-2', name: 'Rig de teste 2', source: 'manual', grade: 'C', delivery_pct: 70, delivery_after_pct: 55, verdict: 'worse', pilot_flagged: false },
        ],
        worse_concentration: { count: 0, tenants: [] },
        auto_exclusions: {
          exclusions: [{ rig_id: 'rig-teste-3', name: 'Rig de teste 3', grade: 'D', tenant_id: 'default', ts: t - 3600, delivery_pct: 30, samples: 5, cause: 'entrega abaixo do piso' }],
        },
        auto_exclusion_aggregates: {
          by_tenant: [{ tenant_id: 'default', count: 1, rigs: 1, top_grade: 'D', delivery_avg_pct: 30, pct: 100 }],
          by_rule: [{ grade_floor: 'D', min_samples: 3, count: 1, tenants: 1, delivery_avg_pct: 30, pct: 100 }],
          top_rigs: [],
          days: null,
        },
      },
    };
  },
};
