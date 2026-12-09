/**
 * CYPHER65 War Room — E2E das seções migradas de Eventos (/v3/eventos/*).
 *
 * Rede: support/net.js (snapshot da fixture + net.mutate). /api/axe-fleet/summary
 * e /api/chart-data vêm de net.override por teste (o caminho /api/chart-data é
 * stub de outro módulo; override tem prioridade). Formatos copiados de
 * axe_fleet/routes.py (fleet_summary) e app.py (api_chart_data).
 * Valores de fixture são dados de teste apenas.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const now = () => Math.floor(Date.now() / 1000);

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

/** Formato de fleet_summary (axe_fleet/routes.py): devices[] com _telemetry e _health. */
function summaryBody() {
  const t = now();
  return {
    total_devices: 2,
    online: 1,
    warning: 0,
    offline: 1,
    devices: [
      {
        id: 'e2e-dev-1',
        name: 'e2e-axe-ok',
        ip_address: '192.0.2.10',
        model: 'Gamma',
        manufacturer: 'Bitaxe',
        status: 'ONLINE',
        agent_managed: false,
        latency_ms: 12,
        advice: [],
        capabilities: ['restart', 'identify'],
        _telemetry: {
          hashrate_hs: 1200000000000,
          temperature: 58,
          chip_temp: 61,
          vr_temp: 72,
          power_watts: 18,
          efficiency_jth: 15,
          fan_rpm: 4200,
          shares_accepted: 980,
          shares_rejected: 20,
          shares_stale: 0,
          best_diff: '7.5G',
          last_share_ts: t - 30,
          age_seconds: 10,
        },
        _health: { score: 92, label: 'healthy' },
      },
      {
        id: 'e2e-dev-2',
        name: 'e2e-axe-off',
        ip_address: '192.0.2.11',
        model: 'Supra',
        manufacturer: 'Bitaxe',
        status: 'OFFLINE',
        latency_ms: null,
        advice: ['sem resposta do equipamento há 12 min'],
        capabilities: [],
        _telemetry: { hashrate_hs: 0, temperature: null, age_seconds: 720 },
        _health: { score: 0, label: 'unknown' },
      },
    ],
  };
}

function timelineMutate(body) {
  const t = body.ts;
  body.timeline_recent = [
    { id: 3, ts: t - 30, event_type: 'BEST_DIFF_BUMP', severity: 'SUCCESS', message: 'e2e novo recorde 7.5G', meta: '{}' },
    { id: 2, ts: t - 60, event_type: 'SHARE_FOUND', severity: 'INFO', message: 'E2E-WORKER share validated by pool (gap Δ42s)', meta: '{}' },
  ];
  body.timeline_last_n = [[t - 5, 'SHARE_FOUND', 'INFO', 'e2e evento do ciclo atual', '{}']];
  body.event_stats = {
    session_share_count: 17,
    session_best_diff_bumps: 2,
    rolling_shares_per_hour: 8.25,
    last_submit_ts: t - 60,
    db_shares_last_hour: 6,
    db_shares_last_day: 140,
    db_best_diffs_last_day: 3,
  };
  body.pool.workers = 321;
  body.pool.lastBlockTime = 7200;
  body.proximity = {
    live_calc: {
      expected_time_seconds: 86400 * 400,
      ticker: [{ ts: t - 20, share_diff_str: '3.21M', share_diff_raw: 3210000, gap: 4.5 }],
    },
  };
}

/** Formato de api_chart_data (app.py): labels em ms, datasets[0].data, events com ts em s. */
function chartReply({ url }) {
  const chart = url.searchParams.get('chart');
  const range = url.searchParams.get('range');
  if (range === 'all') return { status: 402, body: { error: 'PRO', code: 'LICENSE_REQUIRED' } };
  const t = now();
  const labels = [t - 180, t - 120, t - 60].map((s) => s * 1000);
  const data = { hashrate: [1.1e12, 1.2e12, 1.25e12], pool: [5e15, 5.5e15, 6e15], bestdiff: [1e9, 4e9, 7.5e9] }[chart];
  return {
    status: 200,
    body: {
      labels,
      datasets: [{ label: chart, data }],
      events: [{ ts: t - 100, event_type: 'BEST_DIFF_BUMP', severity: 'SUCCESS', message: 'x' }],
      shares: null,
    },
  };
}

async function checks(page, writes) {
  expect(await cspViolations(page)).toEqual([]);
  expect(await seriousAxeViolations(page)).toEqual([]);
  expect(writes).toEqual([]);
}

test.describe('desktop', { tag: '@desktop' }, () => {
  test.beforeEach(({ net }) => {
    net.override['/api/axe-fleet/summary'] = () => ({ status: 200, body: summaryBody() });
    net.override['/api/chart-data'] = chartReply;
    net.mutate = timelineMutate;
  });

  test('/v3/eventos/live-mining: KPIs, exceções, workers e rede da fixture; comandos só no painel atual', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/eventos/live-mining');
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'AO VIVO' })).toBeVisible();
    const kpis = page.getByRole('region', { name: 'Central da frota' });
    await expect(kpis.locator('[data-key="hr"] .ev-cell__value')).toHaveText('1,20 TH/s');
    await expect(kpis.locator('[data-key="offline"] .ev-cell__value')).toHaveText('1');
    await expect(kpis.locator('[data-key="power"] .ev-cell__value')).toHaveText('0,02 kW');
    await expect(kpis.getByText('sem resposta do equipamento há 12 min')).toBeVisible();
    const net = page.getByRole('region', { name: 'Rede e pool' });
    await expect(net.locator('[data-key="height"] .ev-cell__value')).toHaveText('#900000');
    await expect(net.locator('[data-key="pworkers"] .ev-cell__value')).toHaveText('321');
    await expect(net.locator('[data-key="interval"] .ev-cell__detail')).toContainText('não é contagem regressiva');
    const ok = page.getByRole('article', { name: 'e2e-axe-ok' });
    await expect(ok).toContainText('1,20 TH/s');
    await expect(ok).toContainText('980/0/20');
    await expect(ok).toContainText('92/100');
    await expect(ok).toContainText('4.200 rpm');
    const off = page.getByRole('article', { name: 'e2e-axe-off' });
    await expect(off.locator('dt', { hasText: 'Saúde' }).locator('xpath=following-sibling::dd')).toHaveText('—');
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/#live-mining-panel');
    await expect(page.getByRole('button', { name: /restart|reiniciar/i })).toHaveCount(0);
    await expect(page.getByText('7.50 G')).toBeVisible();
    await expect(page.getByText('3.21M · intervalo 4,5 s')).toBeVisible();
    await checks(page, writes);
  });

  test('live-mining: 401 no resumo da frota = SEM AUTORIZAÇÃO com link para entrar', async ({ page, net }) => {
    net.override['/api/axe-fleet/summary'] = () => ({ status: 401, body: { error: 'unauthorized' } });
    await page.goto('/v3/eventos/live-mining');
    await expect(page.getByText(/SEM AUTORIZAÇÃO · o resumo da frota exige login/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Entre no painel com sua conta' })).toHaveAttribute('href', '/');
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('/v3/eventos/graficos: três gráficos SVG com valores da fixture; "tudo" mostra o bloqueio PRO', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/eventos/graficos');
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    const hr = page.getByRole('region', { name: 'Hashrate do worker' });
    await expect(hr.getByRole('img')).toBeVisible();
    await expect(hr.locator('.ev-chart__now')).toContainText('1,25 TH/s');
    await expect(page.getByRole('region', { name: 'Hashrate da pool' }).locator('.ev-chart__now')).toContainText('6,00 PH/s');
    await expect(page.getByRole('region', { name: 'Melhor dificuldade' }).locator('.ev-chart__now')).toContainText('7.50 G');
    await expect(hr.getByText('3 pontos', { exact: false })).toBeVisible();
    await checks(page, writes);
    await hr.getByRole('button', { name: 'tudo' }).click();
    await expect(hr.getByRole('button', { name: 'tudo' })).toHaveAttribute('aria-pressed', 'true');
    await expect(hr.getByText(/recurso PRO/)).toBeVisible();
    expect(writes).toEqual([]);
  });

  test('/v3/eventos/shares: contagens do banco e linha do tempo da fixture', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/eventos/shares');
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    await expect(page.locator('[data-key="session"] .ev-cell__value')).toHaveText('17');
    await expect(page.locator('[data-key="rate"] .ev-cell__value')).toHaveText('8,3');
    await expect(page.locator('[data-key="24h"] .ev-cell__value')).toHaveText('140');
    await expect(page.locator('[data-key="bumps"] .ev-cell__value')).toHaveText('3');
    const feed = page.getByRole('list', { name: 'Eventos de share, mais novos primeiro' });
    await expect(feed.getByRole('listitem')).toHaveCount(2);
    await expect(feed.getByRole('listitem').first()).toContainText('e2e novo recorde 7.5G');
    await checks(page, writes);
  });

  test('shares: conta nomeada sem as chaves do operador = motivo explícito, nada inventado', async ({ page, net }) => {
    net.mutate = (body) => {
      body.tenant_scope = 'e2e-tenant';
      body.data_scope = 'global_public+tenant_fleet';
    };
    await page.goto('/v3/eventos/shares');
    await expect(page.getByText(/dado do operador do servidor, fora do snapshot desta conta/)).toBeVisible();
    await expect(page.locator('[data-key="session"] .ev-cell__value')).toHaveText('—');
  });

  test('/v3/eventos/event-stream: eventos do ciclo por polling do snapshot, sem SSE', async ({ page }) => {
    const writes = trackWrites(page);
    const streams = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/api/stream')) streams.push(req.url());
    });
    await page.goto('/v3/eventos/event-stream');
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    const list = page.getByRole('list', { name: 'Fluxo de eventos, mais novos primeiro' });
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(list).toContainText('e2e evento do ciclo atual');
    await checks(page, writes);
    expect(streams).toEqual([]);
  });

  test('snapshot velho: seções de eventos marcam desatualizado, nunca "ao vivo"', async ({ page, net }) => {
    net.mode = 'stale';
    await page.goto('/v3/eventos/shares');
    await expect(page.locator('.ev-age')).toContainText('desatualizado · snapshot há 15 min');
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test.beforeEach(({ net }) => {
    net.override['/api/axe-fleet/summary'] = () => ({ status: 200, body: summaryBody() });
    net.override['/api/chart-data'] = chartReply;
    net.mutate = timelineMutate;
  });

  for (const path of ['live-mining', 'graficos', 'shares', 'event-stream']) {
    test(`/v3/eventos/${path} cabe em 375 px sem rolagem horizontal`, async ({ page }) => {
      await page.goto(`/v3/eventos/${path}`);
      await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
