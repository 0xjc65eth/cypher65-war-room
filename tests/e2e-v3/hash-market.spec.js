/**
 * CYPHER65 War Room — E2E for the v3 Hash Market module (/v3/hash-market/*).
 * Read-only: market_data + profitability injected into /api/snapshot with
 * net.mutate (shapes of services/hashrate_market.py compute_institutional_view
 * and helpers.py build_economic_scenario_matrix); /api/market/trend from
 * support/stubs/hash-market.js. Fixture values are test data only.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

function withMarket(body) {
  const ts = body.ts;
  const venue = (over) => ({
    venue: 'braiins',
    price_btc_ph_day: 0.0005,
    price_sats_th_day: 50,
    spread_vs_best_pct: 0,
    spread_vs_vwap_pct: -2.5,
    available_ph: 12.3,
    depth_score: 'Deep',
    risk_tier: 1,
    risk_tier_label: 'Tier 1 · Institutional',
    recommendation: 'Preferred venue — best execution',
    estimated: false,
    source: 'braiins',
    score: 1.2,
    roi_pct: 4.2,
    expected_value_btc: 0.00000123,
    estimated_cost_btc: 0.0000045,
    fetched_at: ts - 60,
    meta: {},
    ...over,
  });
  body.market_data = {
    offers: [],
    best_price: '50.00 sats/TH/d',
    updated_at: ts - 30,
    provider_count: 2,
    institutional: {
      regime: 'Wide',
      snapshot: {
        best_price_sats_th_day: 50,
        best_venue: 'braiins',
        spread_vs_second_pct: 3.1,
        total_liquidity_eh: 0.012,
        vwap_4h_btc_ph_day: 0.00051,
        offer_count: 2,
        btc_usd: 95000,
        rent_vs_own: { ratio: 1.2, cheaper_than_own: false, premium_pct: 20, discount_pct: 0, rental_usd_th_day: 0.0475, own_cost_usd_th_day: 0.0414 },
      },
      venues: [
        venue(),
        venue({
          venue: 'parasite',
          estimated: true,
          recommendation: 'Avoid — modeled quote, not executable',
          roi_pct: null,
          risk_tier: 4,
          fetched_at: ts - 1200,
          spread_vs_best_pct: 12.5,
        }),
      ],
      notes: ['Market regime is Wide — spreads are elevated. Consider waiting for normalization if not time-sensitive.'],
      market_intelligence: { status: 'PARTIAL', available_provider_count: 2, total_provider_count: 3, cache_age_seconds: 125, rankings: { cheapest: 'braiins' } },
    },
  };
}

function withScenarios(body) {
  const cell = (value, status) => ({ value, status });
  body.profitability = {
    economic_scenarios: {
      horizon: '24h',
      best_option: 'insufficient',
      scenarios: {
        POOL: { modeled_net_usd_per_day: cell(1.234, 'AVAILABLE'), direct_cost_usd_per_day: cell(null, 'NOT CONFIGURED') },
        SOLO: {
          modeled_ev_btc_per_day: cell(0.00000012, 'AVAILABLE'),
          modeled_net_usd_per_day: cell(null, 'NOT CONFIGURED'),
          direct_cost_usd_per_day: cell(null, 'NOT CONFIGURED'),
          p_block_selected_window_pct: cell(0.0021, 'AVAILABLE'),
        },
        LEASE: { modeled_net_usd_per_day: cell(null, 'UNKNOWN'), direct_cost_usd_per_day: cell(null, 'UNKNOWN') },
        RENTAL: { modeled_net_usd_per_day: cell(null, 'NOT CONFIGURED'), direct_cost_usd_per_day: cell(null, 'NOT CONFIGURED') },
      },
    },
    decision_matrix: { breakeven_cost_per_th_day: 0.0512, affiliate: { provider: 'braiins', url: 'https://example.invalid/aff' } },
  };
}

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

async function assertClean(page, writes) {
  await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
  expect(await cspViolations(page)).toEqual([]);
  expect(await seriousAxeViolations(page)).toEqual([]);
  expect(writes).toEqual([]);
}

const value = (page, key) => page.locator(`.hm__card[data-key="${key}"] .hm__value`);

test.describe('desktop', { tag: '@desktop' }, () => {
  test('mercado: resumo, venues com unidades pt-BR, tendência e compra só como link', async ({ page, net }) => {
    net.mutate = withMarket;
    const writes = trackWrites(page);
    await page.goto('/v3/hash-market/mercado');
    await expect(page.getByRole('heading', { name: 'Hash market · SHA-256', level: 2 })).toBeVisible();
    await expect(page.locator('.hm__badge[data-tone="warning"]')).toHaveText('regime LARGO');
    await expect(value(page, 'best')).toHaveText('50,0 sat/TH/d');
    await expect(value(page, 'btcusd')).toHaveText('US$ 95.000,00');
    await expect(value(page, 'rvo')).toHaveText('aluguel 20 % acima do próprio');
    await expect(page.locator('.hm__facts')).toContainText('PARCIAL · 2/3 provedores');

    const table = page.getByRole('table', { name: /Venues por preço/ });
    const braiins = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /braiins/ }) });
    await expect(braiins).toContainText('US$ 0,0475');
    await expect(braiins).toContainText('+4,2 %');
    await expect(braiins).toContainText('0,00000123 BTC');
    await expect(braiins).toContainText('Nível 1 e até 2 % do melhor preço');
    const parasite = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /parasite/ }) });
    await expect(parasite).toContainText('modelada');
    await expect(parasite).toContainText('desatualizada');
    await expect(parasite).toContainText('Cotação modelada, não executável');
    await expect(page.locator('.hm__notes')).toContainText('Regime de mercado largo');

    await expect(page.getByRole('img', { name: /braiins: 4 pontos.*último 48 sats\/TH\/d/ })).toBeVisible();
    await expect(page.getByRole('img', { name: /nicehash: 4 pontos/ })).toBeVisible();

    const buy = page.getByRole('link', { name: 'Comprar ou alugar hashrate no painel atual' });
    await expect(buy).toHaveAttribute('href', '/#market-panel');
    await expect(page.locator('a[href*="example.invalid"]')).toHaveCount(0);
    await assertClean(page, writes);
  });

  test('mercado vazio: motivo explícito, nenhum preço inventado', async ({ page, net }) => {
    net.mutate = (body) => {
      body.market_data = { offers: [], best_price: null, updated_at: null, provider_count: 0, loading: true, affiliate: null, institutional: { regime: 'No Data', snapshot: null, venues: [], notes: [], market_intelligence: { status: 'NO DATA', available_provider_count: 0, total_provider_count: 3, cache_age_seconds: null, rankings: {} } } };
    };
    await page.goto('/v3/hash-market/mercado');
    await expect(page.getByText(/Mercado ainda não consultado/)).toBeVisible();
    await expect(value(page, 'best')).toHaveText('—');
    await expect(page.locator('.hm__badge').first()).toHaveText('melhor —');
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('matriz: NÃO CONFIGURADO/DESCONHECIDO preservados, sem afiliado, sem promessa', async ({ page, net }) => {
    net.mutate = withScenarios;
    const writes = trackWrites(page);
    await page.goto('/v3/hash-market/matriz');
    await expect(page.getByRole('heading', { name: 'Comparação / cenários', level: 2 })).toBeVisible();
    await expect(page.locator('.hm__horizon')).toHaveText('MODELADO · horizonte 24h');
    await expect(value(page, 'POOL')).toHaveText('US$ 1,23/dia');
    await expect(page.locator('.hm__card[data-key="POOL"]')).toContainText('custo direto NÃO CONFIGURADO');
    await expect(value(page, 'SOLO')).toHaveText('0,00000012 BTC/dia');
    await expect(page.locator('.hm__card[data-key="SOLO"]')).toContainText('não é prazo');
    await expect(page.locator('.hm__card[data-key="SOLO"]')).toContainText('P(bloco em 24 h) modelada: 0,0021 %');
    await expect(value(page, 'LEASE')).toHaveText('DESCONHECIDO');
    await expect(page.locator('.hm__badge').first()).toHaveText('DADOS INSUFICIENTES');
    await expect(page.locator('.hm__reco')).toContainText('Nenhum cenário configurado');
    await expect(page.locator('a[href*="example.invalid"]')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /comprar ou alugar no painel atual/ })).toHaveAttribute('href', '/#market-panel');
    await assertClean(page, writes);
  });

  test('matriz em conta nomeada: dado do operador, sem números', async ({ page, net }) => {
    net.mutate = (body) => {
      delete body.worker;
      delete body.all_workers;
      body.tenant_scope = 'e2e-tenant';
      body.data_scope = 'global_public+tenant_fleet';
    };
    await page.goto('/v3/hash-market/matriz');
    await expect(page.locator('.hm__gate[data-gate="tenant"]')).toContainText('Dado do operador');
    await expect(page.locator('.hm__card')).toHaveCount(0);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('tendência 401: SEM AUTORIZAÇÃO com link para entrar', async ({ page, net }) => {
    net.mutate = withMarket;
    net.override['/api/market/trend'] = () => ({ status: 401, body: { error: 'unauthorized' } });
    await page.goto('/v3/hash-market/mercado');
    await expect(page.locator('.hm__gate[data-gate="auth"]')).toContainText('SEM AUTORIZAÇÃO');
    await expect(page.getByRole('link', { name: 'entrar no painel' })).toHaveAttribute('href', '/');
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('mercado e matriz cabem em 375 px sem rolagem horizontal', async ({ page, net }) => {
    net.mutate = (body) => {
      withMarket(body);
      withScenarios(body);
    };
    for (const path of ['/v3/hash-market/mercado', '/v3/hash-market/matriz']) {
      await page.goto(path);
      await expect(page.locator('.hm__value').first()).toBeVisible();
      const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
      expect(widths.doc, path).toBeLessThanOrEqual(375);
      expect(widths.body, path).toBeLessThanOrEqual(375);
      expect(await seriousAxeViolations(page)).toEqual([]);
    }
  });
});
