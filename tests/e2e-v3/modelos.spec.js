/**
 * CYPHER65 War Room — E2E for the v3 Modelos module (/v3/modelos/*).
 * Read-only probability models fed by /api/snapshot (proximity + block_hunt
 * injected per test with net.mutate, same keys as services/proximity.py and
 * services/snapshot_enrichment.py _compute_block_hunt) and /api/chart-data
 * (support/stubs/modelos.js). Fixture values are test data only.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

/** Proximity/block_hunt do operador (formas de compute_proximity/_compute_block_hunt). */
function withModels(body) {
  const ts = body.ts;
  body.proximity = {
    ts,
    best_diff_raw: 4.5e9,
    all_time_best_diff_str: '4.50G',
    network_difficulty_str: '120.00T',
    network_difficulty_raw: 1.2e14,
    worker_hashrate_ths: 1.25,
    pct_of_network_cur: 0.00375,
    distance_factor: 26666.67,
    expected_time_seconds: 412316860,
    blocks_per_year: 0.0765,
    chance_per_share_label: null,
    chance_per_share_pct: 2.5e-8,
    trend_1h_pct: 2.5,
    trend_label: 'flat',
    hot_streak: false,
    next_milestone_pct: 0.01,
    milestones_achieved: [0.001],
    model_context: { assumptions: ['constant hashrate', 'constant network difficulty', 'independent hashes'] },
    session_evidence: {
      session_shares: 120,
      valid_modeled_shares: 12,
      sample_count: 12,
      observed_window_seconds: 1800,
      last_share_age_seconds: 20,
      data_gaps: null,
      avg_share_difficulty: 3000000,
      share_diff_trend: 'STABLE',
      evidence_state: 'PARTIAL',
    },
    live_calc: {
      latest: {
        ts: ts - 20,
        share_diff_str: '3.00M',
        hashes_attempted_str: '1.288e+16',
        gap: 30,
        p_block_this_share_pct_str: '2.5000e-6%',
        instantaneous_hr_str: '1.25 TH/s',
        session_share_count_at_time: 120,
      },
      session_totals: { shares_so_far: 120, avg_share_diff_str: '3.00M', cum_p_block_pct_str: '3.0000e-4%', expected_blocks_str: '3.0000e-6' },
      ticker: [{ ts: ts - 50, share_diff_str: '2.90M', gap: 28, instantaneous_hr_str: '1.20 TH/s' }],
    },
  };
  body.block_hunt = {
    network_difficulty: 1.2e14,
    best_difficulty: 4.5e9,
    best_share_target_ratio: 3.75e-5,
    modeled_share_probability: 2.5e-8,
    expected_time_seconds: 412316860,
    cumulative_p_block: 3.0e-6,
    best_diff_worker: 'e2e-test-worker',
  };
}

/** Conta nomeada: só as chaves públicas (routes/dashboard_routes.py PUBLIC_SNAPSHOT_KEYS). */
function asTenant(body) {
  delete body.worker;
  delete body.all_workers;
  delete body.proximity;
  delete body.block_hunt;
  body.tenant_scope = 'e2e-tenant';
  body.data_scope = 'global_public+tenant_fleet';
}

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

const card = (page, key) => page.locator(`.modelos__card[data-key="${key}"] .modelos__value`).first();

async function assertClean(page, writes) {
  await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
  await expect(page.locator('.modelos__note')).toContainText('Modelo estatístico, não prazo, progresso ou garantia');
  expect(await cspViolations(page)).toEqual([]);
  expect(await seriousAxeViolations(page)).toEqual([]);
  expect(writes).toEqual([]);
}

test.describe('desktop', { tag: '@desktop' }, () => {
  test('modelo de bloco: valores do modelo, premissas, intervalo "não é prazo" e simulação local', async ({ page, net }) => {
    net.mutate = withModels;
    const writes = trackWrites(page);
    await page.goto('/v3/modelos/modelo-de-bloco');
    await expect(page.getByRole('heading', { name: 'Modelo de bloco', level: 2 })).toBeVisible();
    await expect(card(page, 'net')).toHaveText('120 T');
    await expect(card(page, 'best')).toHaveText('4.50 G');
    await expect(card(page, 'ratio')).toHaveText('3,75e−3 %');
    await expect(card(page, 'pblock')).toHaveText('2,50e−6 %');
    await expect(card(page, 'interval')).toHaveText('13,1 anos');
    await expect(page.locator('.modelos__card[data-key="interval"] .modelos__detail').first()).toContainText('não é prazo');
    await expect(card(page, 'cum')).toHaveText('3,00e−4 %');
    await expect(page.locator('.modelos__note')).toContainText('1,25 TH/s');
    await expect(page.locator('.modelos__note')).toContainText('hashes independentes');
    await expect(page.getByText(/ao vivo/).first()).toBeVisible();

    await page.getByLabel('Variação simulada da dificuldade da rede').fill('100');
    await expect(page.locator('.modelos__card[data-key="diff"] .modelos__value')).toHaveText('240 T');
    await expect(page.locator('.modelos__card[data-key="interval"] .modelos__value').nth(1)).toHaveText('26,1 anos');
    await expect(page.getByText(/vai encontrar|garantido/i)).toHaveCount(0);
    await assertClean(page, writes);
  });

  test('best-share, evidência e solo mostram a fixture, nada inventado', async ({ page, net }) => {
    net.mutate = withModels;
    const writes = trackWrites(page);
    await page.goto('/v3/modelos/best-share');
    await expect(card(page, 'hero')).toHaveText('0,0038 %');
    await expect(card(page, 'distance')).toHaveText('26.667×');
    await expect(card(page, 'trend')).toHaveText('+2,5 %');
    await expect(page.getByRole('table', { name: /Shares recentes/ })).toContainText('2.90M');
    await assertClean(page, writes);

    await page.goto('/v3/modelos/evidencia');
    await expect(page.locator('.modelos__badge')).toHaveText('PARCIAL');
    await expect(card(page, 'shares')).toHaveText('120');
    await expect(card(page, 'gaps')).toHaveText('—');
    await expect(card(page, 'avg')).toHaveText('3.00 M');
    await assertClean(page, writes);

    await page.goto('/v3/modelos/solo');
    await expect(page.locator('.modelos__badge')).toHaveText('PRONTO');
    await expect(card(page, 'hr')).toHaveText('1,25 TH/s');
    await expect(card(page, 'year')).toHaveText('0,08');
    await expect(card(page, 'best')).toHaveText('4.50G');
    await assertClean(page, writes);
  });

  test('P(≥1) e distribuição: séries do /api/chart-data com alvo e percentis', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/modelos/probabilidade');
    await expect(page.locator('.modelos__badge')).toHaveText('3,00e−4 %');
    await expect(page.getByRole('img', { name: /P\(≥1\) estimada da sessão: 3 pontos/ })).toBeVisible();
    await assertClean(page, writes);

    await page.goto('/v3/modelos/distribuicao');
    await expect(page.locator('.modelos__badge')).toHaveText('12 shares · alvo 120 T');
    const table = page.getByRole('table', { name: /Shares por faixa/ });
    await expect(table.getByRole('row')).toHaveCount(6);
    await expect(table).toContainText('5.00M · alvo da rede');
    await expect(page.locator('.modelos__summary')).toContainText('P502.50 M');
    await expect(page.locator('.modelos__summary')).toContainText('Janela30 min');
    await assertClean(page, writes);
  });

  test('conta nomeada: dado do operador, sem números; chart-data 403 tem texto próprio', async ({ page, net }) => {
    net.mutate = asTenant;
    net.override['/api/chart-data'] = () => ({ status: 403, body: { error: 'forbidden', code: 'OPERATOR_SCOPED_DATA' } });
    const writes = trackWrites(page);
    await page.goto('/v3/modelos/modelo-de-bloco');
    await expect(page.locator('.modelos__gate[data-gate="tenant"]')).toContainText('Dado do operador');
    await expect(page.locator('.modelos__card')).toHaveCount(0);
    await assertClean(page, writes);

    await page.goto('/v3/modelos/probabilidade');
    await expect(page.locator('.modelos__gate[data-gate="tenant"]')).toContainText('não são separadas por conta');
    await assertClean(page, writes);
  });

  test('chart-data 401: SEM AUTORIZAÇÃO com link para entrar', async ({ page, net }) => {
    net.override['/api/chart-data'] = () => ({ status: 401, body: { error: 'unauthorized' } });
    await page.goto('/v3/modelos/distribuicao');
    await expect(page.locator('.modelos__gate[data-gate="auth"]')).toContainText('SEM AUTORIZAÇÃO');
    await expect(page.getByRole('link', { name: 'entrar no painel' })).toHaveAttribute('href', '/');
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('snapshot velho: fonte desatualizada, nunca "ao vivo"', async ({ page, net }) => {
    net.mode = 'stale';
    net.mutate = withModels;
    await page.goto('/v3/modelos/solo');
    await expect(page.locator('.modelos__source')).toContainText('desatualizado');
    await expect(page.locator('.modelos__source')).toContainText('há 15 min');
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('modelo de bloco e distribuição cabem em 375 px sem rolagem horizontal', async ({ page, net }) => {
    net.mutate = withModels;
    for (const path of ['/v3/modelos/modelo-de-bloco', '/v3/modelos/best-share', '/v3/modelos/distribuicao']) {
      await page.goto(path);
      await expect(page.locator('.modelos__value, .modelos__badge').first()).toBeVisible();
      const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
      expect(widths.doc, path).toBeLessThanOrEqual(375);
      expect(widths.body, path).toBeLessThanOrEqual(375);
      expect(await seriousAxeViolations(page)).toEqual([]);
    }
  });
});
