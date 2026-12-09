/**
 * CYPHER65 War Room — E2E for the v3 Carteira module (/v3/carteira/*).
 * Read-only: account + btc_address injected into /api/snapshot with
 * net.mutate (shape of services/polling.py _do_poll); /api/license-status
 * from support/stubs/carteira.js. Every value here is test data only: the
 * wallet address is obviously fictitious (not valid bech32).
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const FAKE_ADDR = 'bc1qtesteficticio000000000000000000abcdef';

function withAccount(body) {
  body.btc_address = FAKE_ADDR;
  body.account = {
    ln_address: 'teste@exemplo.invalid',
    total_diff: 4.5e12,
    metadata: { highest_blockheight: 880123, block_count: 2 },
    diffRank: '#12',
    loyaltyRank: '#40',
    combinedScore: 1234.6,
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

const reading = (page, label) => page.locator('.carteira .reading').filter({ has: page.locator('.reading__label', { hasText: label }) });

test.describe('desktop', { tag: '@desktop' }, () => {
  test('conta: valores da pool em pt-BR, blocos e idade da fonte', async ({ page, net }) => {
    net.mutate = withAccount;
    const writes = trackWrites(page);
    await page.goto('/v3/carteira/conta');
    await expect(page.getByRole('heading', { name: 'Conta na pool', level: 2 })).toBeVisible();
    await expect(page.locator('.carteira__badge')).toHaveText('2 blocos encontrados');
    await expect(reading(page, 'Endereço Lightning').locator('.reading__number')).toHaveText('teste@exemplo.invalid');
    await expect(reading(page, 'Dificuldade total').locator('.reading__value')).toHaveText('4.50 T');
    await expect(reading(page, 'Bloco mais alto').locator('.reading__number')).toHaveText('#880.123');
    await expect(reading(page, 'Combinado').locator('.reading__number')).toHaveText('1.235');
    await expect(reading(page, 'Rank de dificuldade').locator('.reading__number')).toHaveText('#12');
    await expect(page.locator('.carteira__source')).toContainText('ao vivo');
    await assertClean(page, writes);
  });

  test('conta sem rank: rótulo derivado marcado, sem blocos inventados', async ({ page, net }) => {
    net.mutate = (body) => {
      body.account = { metadata: { block_count: 150 } };
    };
    await page.goto('/v3/carteira/conta');
    await expect(reading(page, 'Rank de dificuldade').locator('.reading__number')).toHaveText('TOP 25%');
    await expect(reading(page, 'Rank de dificuldade')).toContainText('derivado do nº de blocos');
    await expect(reading(page, 'Endereço Lightning').locator('.reading__number')).toHaveText('—');
  });

  test('identidade: endereço com dígitos de verificação, saúde e ação só como link', async ({ page, net }) => {
    net.mutate = withAccount;
    const writes = trackWrites(page);
    await page.goto('/v3/carteira/identidade');
    await expect(page.getByRole('heading', { name: 'Identidade da wallet', level: 2 })).toBeVisible();
    await expect(page.locator('.carteira__addr')).toHaveText(FAKE_ADDR);
    await expect(page.locator('.carteira__addr-ck')).toHaveText('abcdef');
    await expect(page.locator('.carteira__health')).toContainText(/\d\/6 verificações/);
    await expect(page.locator('.carteira__checks li')).toHaveCount(6);
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/#account-panel');
    await assertClean(page, writes);
  });

  test('identidade sem wallet: estado próprio', async ({ page }) => {
    await page.goto('/v3/carteira/identidade');
    await expect(page.getByText(/Nenhuma wallet conectada/)).toBeVisible();
  });

  test('upgrade BTC: plano sem chave, checkout indisponível com motivo, ação como link', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/carteira/upgrade-btc');
    await expect(page.getByRole('heading', { name: 'Plano e upgrade BTC', level: 2 })).toBeVisible();
    await expect(page.locator('[data-key="mode"]')).toContainText('Licenciado');
    await expect(page.locator('[data-key="tier"]')).toHaveText('GRÁTIS');
    await expect(page.locator('[data-key="upgrade"]')).toHaveText('PRO · US$ 9/mês');
    await expect(page.locator('[data-key="checkout"]')).toContainText('pagamentos reais desativados');
    await expect(reading(page, 'BTCPay').locator('.reading__number')).toHaveText('inativo');
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/#account-panel');
    await assertClean(page, writes);
  });

  test('upgrade BTC 401: SEM AUTORIZAÇÃO com link para entrar', async ({ page, net }) => {
    net.override['/api/license-status'] = () => ({ status: 401, body: { error: 'unauthorized' } });
    await page.goto('/v3/carteira/upgrade-btc');
    await expect(page.getByText(/SEM AUTORIZAÇÃO/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Entrar no painel' })).toHaveAttribute('href', '/');
  });

  test('conta em tenant nomeado: dado do operador, sem números', async ({ page, net }) => {
    net.mutate = (body) => {
      delete body.worker;
      delete body.all_workers;
      body.tenant_scope = 'e2e-tenant';
      body.data_scope = 'global_public+tenant_fleet';
    };
    await page.goto('/v3/carteira/conta');
    await expect(page.getByText(/dado do operador/)).toBeVisible();
    await expect(page.locator('.carteira .reading')).toHaveCount(0);
  });

  test('snapshot fora do ar: erro explícito', async ({ page, net }) => {
    net.mode = 'error';
    await page.goto('/v3/carteira/conta');
    await expect(page.getByText(/Não foi possível ler o snapshot/)).toBeVisible();
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('carteira cabe em 375 px sem rolagem horizontal', async ({ page, net }) => {
    net.mutate = withAccount;
    for (const path of ['/v3/carteira/conta', '/v3/carteira/identidade', '/v3/carteira/upgrade-btc']) {
      await page.goto(path);
      await expect(page.locator('h2.painel__heading')).toBeVisible();
      await expect(page.locator('.carteira__source')).toBeVisible();
      const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
      expect(widths.doc, path).toBeLessThanOrEqual(375);
      expect(widths.body, path).toBeLessThanOrEqual(375);
      expect(await seriousAxeViolations(page)).toEqual([]);
    }
  });
});
