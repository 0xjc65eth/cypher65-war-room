/**
 * CYPHER65 War Room — E2E do módulo Análise (/v3/analise/*).
 * Seções somente leitura alimentadas por /api/snapshot (fixture de
 * ./support/net.js + campos extras via net.mutate, sem editar a fixture) e,
 * no ranking, GET /api/leaderboard (./support/stubs/analise.js).
 * Valores são dados de teste apenas; endereços são rótulos falsos.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const N = ' ';

/** Campos do snapshot que a fixture não traz (formato de services/polling.py e afins). */
function enrich(body) {
  body.pool = {
    ...body.pool,
    hashrate: 5000000000000000,
    workers: 12,
    users: 3,
    highestDifficulty: 2000000000000,
    lastBlockHeight: 899000,
    lastBlockTimestamp: body.ts - 3600,
    workSinceLastBlock: 60000000000000,
    workPct: 50,
  };
  body.pool_detection = { host: 'e2e.pool.invalid', provider_id: 'e2e', label: 'E2E Pool', has_stats_api: true, chain: 'btc', chain_source: 'provider_registry' };
  body.pool_worker = { source: 'api', chain: 'btc' };
  body.btc_price = { ...body.btc_price, brl: 500000, eur: 88000, gbp: 75000 };
  body.halving = {
    next_height: 1050000,
    blocks_remaining: 50000,
    estimated_days_remaining: 347.2,
    current_reward_btc: 3.125,
    next_reward_btc: 1.5625,
    epoch_label: '#5/33',
    pct_complete: 76.19,
    avg_block_time_s: 600,
  };
  body.mempool_fees = { fastestFee: 12, halfHourFee: 8, hourFee: 5, economyFee: 3, minimumFee: 1 };
  body.proximity = { chance_per_share_raw: 5, chance_per_share_pct: 0.0000000004 };
  body.alerts_recent = [];
  body.command_center = [
    { id: 'fleet_attention', severity: 'warn', title: '1 minerador(es) precisam de atenção', message: 'Há device(s) OFFLINE ou WARNING na frota.', action: 'VER FLEET', target: 'fleet', panel: 'axe-fleet-panel', url: null },
    { id: 'affiliate_buy', severity: 'info', title: 'Cartão comercial e2e', message: '', action: 'COMPRAR', target: 'market', url: null },
    { id: 'externo', severity: 'info', title: 'Cartão externo e2e', message: '', action: 'ABRIR', target: 'market', url: 'https://example.invalid/' },
  ];
  body.profitability = {
    cost_mode: 'power',
    cost_model_configured: true,
    cost_power_watts: 3250,
    cost_tariff_per_kwh: 0.08,
    cost_per_kwh: 0.08,
    active_currency_val: 'USD',
    share_of_network_pct: 0.00000016,
    pool_fee_pct: 1.5,
    orphan_pct: 0.5,
    net_btc_per_day_pool: 0.00001234,
    fiat_per_day_pool: { USD: 1.17, BRL: 6.17, EUR: 1.09, GBP: 0.93 },
    fiat_per_month_pool: { USD: 35.1, BRL: 185.1, EUR: 32.6, GBP: 27.9 },
    breakeven_cost_per_th_day: 0.0456,
    net_btc_per_day_solo: 0.0000125,
    solo_p_day_pct: 0.00002,
    solo_p_year_pct: 0.73,
    solo_p_5year_pct: 3.6,
    solo_expected_blocks_per_year: 0.0073,
    solo_expected_time_to_block_days: 50000,
  };
  body.network_share_gauge = { worker_pct: 0.000156, pool_pct: 0.625, worker_share_of_pool_pct: 0.025, has_data: true };
  body.luck_estimate = { round_progress_pct: 42.5 };
  body.milestones = [
    { tier: 'BRONZE', label: '120 shares this session', value: 'x' },
    { tier: 'SILVER', label: 'uptime ≥ 7 days', value: 'y' },
  ];
  body.leaderboard_table_top_30 = Array.from({ length: 30 }, (_, i) => ({
    address: `e2e-endereco-${i + 1}`,
    diff_rank: i + 1,
    loyalty_rank: i + 2,
    combined_score: 100 - i,
    total_blocks: 0,
  }));
  body.leaderboard_total = 35;
}

const reading = (page, label) =>
  page.locator('.analise .reading').filter({ has: page.locator('.reading__label', { hasText: label }) }).first();

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

/** Cada seção: o que a fixture (+ enrich) tem de mostrar. */
const SECTIONS = {
  worker: async (page) => {
    await expect(reading(page, 'Hashrate do worker')).toContainText('1,25 TH/s');
    await expect(reading(page, 'Saúde da frota local').locator('.reading__number')).toHaveText('2/2');
    await expect(reading(page, 'P(bloco) por share')).toContainText('4,00e-8');
    await expect(page.locator('.analise__badge')).toHaveText('MINERANDO');
  },
  diagnosticos: async (page) => {
    await expect(page.getByRole('link', { name: 'VER FROTA →' })).toHaveAttribute('href', '/v3/equipamentos/telemetria');
    await expect(page.getByText('Cartão comercial e2e')).toHaveCount(0);
    await expect(page.getByText('Cartão externo e2e')).toHaveCount(0);
    await expect(page.locator('a[href^="http"]')).toHaveCount(0);
  },
  pool: async (page) => {
    await expect(reading(page, 'Hashrate da pool')).toContainText('5,00 PH/s');
    await expect(reading(page, 'Workers / usuários').locator('.reading__number')).toHaveText('12 / 3');
    await expect(reading(page, 'Último bloco da pool').locator('.reading__number')).toHaveText(`#899${N}000`);
    await expect(page.getByText('E2E Pool', { exact: true })).toBeVisible();
  },
  rede: async (page) => {
    await expect(reading(page, 'Altura').locator('.reading__number')).toHaveText(`#900${N}000`);
    await expect(reading(page, 'BTC / USD').locator('.reading__number')).toHaveText('95.000');
    await expect(reading(page, 'BTC / BRL').locator('.reading__number')).toHaveText('500.000');
    await expect(reading(page, 'BTC / JPY').locator('.reading__number')).toHaveText('—');
  },
  halving: async (page) => {
    await expect(reading(page, 'Blocos restantes').locator('.reading__number')).toHaveText(`50${N}000`);
    await expect(reading(page, 'Recompensa atual').locator('.reading__number')).toHaveText('3,125');
    await expect(reading(page, 'Dias · estimativa')).toContainText('não é data garantida');
    await expect(page.locator('.analise__badge')).toHaveText('época #5/33');
  },
  taxas: async (page) => {
    await expect(reading(page, 'Mais rápida')).toContainText('12 sat/vB');
    await expect(reading(page, 'Mínima')).toContainText('1 sat/vB');
  },
  cenarios: async (page) => {
    await expect(reading(page, 'BTC/dia · modelo').locator('.reading__number')).toHaveText('0,00001234');
    await expect(page.getByText('energia: US$ 0,0800/kWh · 3.250 W')).toBeVisible();
    await page.getByRole('button', { name: 'Solo' }).click();
    await expect(reading(page, 'Intervalo médio · modelo')).toContainText('não é prazo');
    await expect(page.getByText(/lucro/i)).toHaveCount(0);
  },
  participacao: async (page) => {
    await expect(page.locator('.analise__gauge[data-key="round"] .analise__gauge-value')).toHaveText('42,5 %');
    await expect(page.locator('.analise__gauge[data-key="worker"] .analise__gauge-value')).toHaveText('0,000156 %');
  },
  marcos: async (page) => {
    await expect(page.getByText('tempo online ≥ 7 dias')).toBeVisible();
    await expect(page.getByText('PRATA')).toBeVisible();
    await expect(page.locator('.analise__badge')).toHaveText('2 atingidos');
  },
  ranking: async (page) => {
    const table = page.getByRole('table', { name: /Ranking da pool/ });
    await expect(table.getByRole('row')).toHaveCount(31);
    await expect(table.getByRole('rowheader', { name: 'e2e-endereco-1', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Carregar mais 50' }).click();
    await expect(table.getByRole('row')).toHaveCount(36);
    await expect(table.getByRole('rowheader', { name: 'e2e-endereco-35', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Carregar mais/ })).toHaveCount(0);
  },
};

test.describe('desktop', { tag: '@desktop' }, () => {
  for (const [id, check] of Object.entries(SECTIONS)) {
    test(`/v3/analise/${id}: seção migrada com os valores da fixture, sem CSP/axe/escrita`, async ({ page, net }) => {
      net.mutate = enrich;
      const writes = trackWrites(page);
      await page.goto(`/v3/analise/${id}`);
      await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
      await expect(page.locator(`.analise[data-section="${id}"] h2`).first()).toBeVisible();
      await check(page);
      expect(await cspViolations(page)).toEqual([]);
      expect(await seriousAxeViolations(page)).toEqual([]);
      expect(writes).toEqual([]);
    });
  }

  test('fixture crua: campos ausentes viram — com motivo, nunca 0 inventado', async ({ page }) => {
    await page.goto('/v3/analise/pool');
    await expect(reading(page, 'Workers / usuários').locator('.reading__number')).toHaveText('—');
    await page.goto('/v3/analise/taxas');
    await expect(page.getByText(/Taxas do mempool indisponíveis/)).toBeVisible();
    await page.goto('/v3/analise/marcos');
    await expect(page.getByText('Marcos ausentes no snapshot.')).toBeVisible();
  });

  test('ranking: páginas extras com 403 têm estado próprio, sem botão de repetir', async ({ page, net }) => {
    net.mutate = enrich;
    net.override['/api/leaderboard'] = () => ({ status: 403, body: { error: 'forbidden', code: 'OPERATOR_SCOPED_DATA' } });
    await page.goto('/v3/analise/ranking');
    await page.getByRole('button', { name: 'Carregar mais 50' }).click();
    await expect(page.getByRole('alert')).toContainText('SEM AUTORIZAÇÃO para as próximas páginas');
    await expect(page.getByRole('button', { name: /Carregar mais|Tentar/ })).toHaveCount(0);
    await expect(page.getByRole('table', { name: /Ranking da pool/ }).getByRole('row')).toHaveCount(31);
  });

  test('tenant nomeado: dados do operador fora do snapshot têm estado próprio', async ({ page, net }) => {
    net.mutate = (body) => {
      enrich(body);
      for (const k of ['worker', 'all_workers', 'command_center', 'profitability', 'network_share_gauge', 'milestones', 'leaderboard_table_top_30']) delete body[k];
      body.tenant_scope = 'e2e-tenant';
      body.data_scope = 'global_public+tenant_fleet';
    };
    for (const id of ['worker', 'diagnosticos', 'cenarios', 'participacao', 'marcos', 'ranking']) {
      await page.goto(`/v3/analise/${id}`);
      await expect(page.getByText(/não vem no snapshot desta conta/)).toBeVisible();
    }
    // Dados públicos continuam visíveis para o tenant.
    await page.goto('/v3/analise/rede');
    await expect(reading(page, 'BTC / USD').locator('.reading__number')).toHaveText('95.000');
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('snapshot velho e snapshot fora: desatualizado com idade; erro sem valor inventado', async ({ page, net }) => {
    net.mode = 'stale';
    await page.goto('/v3/analise/rede');
    await expect(reading(page, 'Altura').locator('.reading__state')).toHaveText('desatualizado');
    await expect(page.locator('.analise__source')).toContainText('desatualizado');
    net.mode = 'error';
    await page.goto('/v3/analise/rede');
    await expect(page.getByRole('alert')).toContainText('Não foi possível ler o snapshot');
    await expect(page.locator('.analise .reading')).toHaveCount(0);
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  for (const id of ['ranking', 'cenarios', 'pool', 'diagnosticos']) {
    test(`/v3/analise/${id} cabe em 375 px sem rolagem horizontal`, async ({ page, net }) => {
      net.mutate = enrich;
      await page.goto(`/v3/analise/${id}`);
      await expect(page.locator(`.analise[data-section="${id}"] h2`).first()).toBeVisible();
      await expect(page.locator('.painel__readings, table, .analise__cards').first()).toBeVisible();
      const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
      expect(widths.doc).toBeLessThanOrEqual(375);
      expect(widths.body).toBeLessThanOrEqual(375);
      const clipped = await page.$$eval('.analise .reading__value, .analise td, .analise th', (els) =>
        els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
      );
      expect(clipped).toEqual([]);
      expect(await seriousAxeViolations(page)).toEqual([]);
    });
  }
});
