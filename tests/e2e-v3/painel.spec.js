/**
 * CYPHER65 War Room — E2E for the v3 Painel console (/v3/painel/console).
 * Read-only screen fed by /api/snapshot (fixture via page.route in
 * ./support/net.js). Fixture values are test data only.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const N = ' ';
const LONG_NAME = `e2e-${'longo'.repeat(16)}-sem-espacos`;

const panel = (page) => page.getByRole('tabpanel');
const quotes = (page) => page.getByRole('region', { name: 'Cotações' });
const kpis = (page) => page.getByRole('region', { name: 'Worker' });
const table = (page) => page.getByRole('table', { name: /Workers da pool/ });
const reading = (region, label) =>
  region.locator('.reading').filter({ has: region.page().locator('.reading__label', { hasText: label }) });
const row = (page, name) => table(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });

/** Falha se a página fizer qualquer requisição que muda estado. */
function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

test.describe('desktop', { tag: '@desktop' }, () => {
  test('console mostra os valores da fixture com unidade e a idade de cada fonte', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/painel/console');

    const btc = reading(quotes(page), 'Preço BTC / USD');
    await expect(btc.locator('.reading__number')).toHaveText(`95${N}000`);
    await expect(btc.locator('.reading__unit')).toHaveText('USD');
    await expect(btc.locator('.reading__state')).toHaveText('ao vivo');
    await expect(reading(quotes(page), 'Altura da rede').locator('.reading__number')).toHaveText(`900${N}000`);
    await expect(reading(quotes(page), 'Dificuldade da rede')).toContainText('120 T');

    await expect(reading(kpis(page), 'Hashrate do worker')).toContainText('1,25 TH/s');
    await expect(reading(kpis(page), 'Melhor share')).toContainText('4.50 G');
    await expect(reading(kpis(page), 'Workers observados').locator('.reading__number')).toHaveText('2');
    await expect(reading(kpis(page), 'Última share').locator('.reading__number')).toHaveText(/^há [2-5]\d s$/);

    await expect(table(page).getByRole('row')).toHaveCount(3);
    const first = row(page, 'e2e-test-worker');
    await expect(first).toContainText('1,25 TH/s');
    await expect(first).toContainText(/há [2-5]\d s/);
    await expect(first).toContainText('da pool · ');
    await expect(first).not.toContainText('sem share recente');
    const second = row(page, 'e2e-test-worker-2');
    await expect(second.getByRole('cell').nth(1)).toHaveText('há 6 minsem share recente');
    await expect(table(page).getByText('ao vivo', { exact: true })).toHaveCount(0);
    await expect(panel(page).getByText('ao vivo', { exact: true }).first()).toBeVisible();
    expect(writes).toEqual([]);
    expect(await cspViolations(page)).toEqual([]);
  });

  test('snapshot velho: leituras desatualizadas com a idade, nunca "ao vivo"', async ({ page, net }) => {
    net.mode = 'stale';
    await page.goto('/v3/painel/console');

    await expect(reading(quotes(page), 'Preço BTC / USD').locator('.reading__state')).toHaveText('desatualizado');
    await expect(reading(quotes(page), 'Preço BTC / USD').locator('.reading__age')).toHaveText('há 15 min');
    await expect(reading(kpis(page), 'Hashrate do worker').locator('.reading__state')).toHaveText('desatualizado');
    await expect(row(page, 'e2e-test-worker')).toContainText('desatualizado');
    await expect(panel(page).getByText('ao vivo', { exact: true })).toHaveCount(0);
  });

  test('pool.stale com snapshot fresco: worker e tabela desatualizados, cotações ao vivo', async ({ page, net }) => {
    net.mutate = (body) => {
      body.pool.stale = true;
    };
    await page.goto('/v3/painel/console');

    await expect(reading(quotes(page), 'Preço BTC / USD').locator('.reading__state')).toHaveText('ao vivo');
    await expect(kpis(page).locator('.reading__state')).toHaveText(Array(4).fill('desatualizado'));
    await expect(row(page, 'e2e-test-worker')).toContainText('desatualizado');
    await expect(table(page).getByText('ao vivo', { exact: true })).toHaveCount(0);
  });

  test('tenant sem workers: linha de texto honesta, sem tabela e sem 0 inventado', async ({ page, net }) => {
    net.mutate = (body) => {
      delete body.worker;
      delete body.all_workers;
      body.tenant_scope = 'e2e-tenant';
    };
    await page.goto('/v3/painel/console');

    await expect(panel(page).getByText(/Nenhum worker para mostrar: .*escopo desta conta/)).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(kpis(page).locator('.reading__number')).toHaveText(Array(4).fill('—'));
    await expect(reading(quotes(page), 'Preço BTC / USD').locator('.reading__number')).toHaveText(`95${N}000`);
  });

  test('ordena a tabela pelo teclado, com aria-sort no cabeçalho', async ({ page }) => {
    await page.goto('/v3/painel/console');
    const header = (name) => table(page).getByRole('columnheader', { name });
    await expect(header(/Hashrate/)).toHaveAttribute('aria-sort', 'descending');

    await header(/Worker/).getByRole('button').focus();
    await page.keyboard.press('Enter');
    await expect(header(/Worker/)).toHaveAttribute('aria-sort', 'ascending');
    await page.keyboard.press('Space');
    await expect(header(/Worker/)).toHaveAttribute('aria-sort', 'descending');
    await expect(table(page).getByRole('rowheader')).toHaveText(['e2e-test-worker-2', 'e2e-test-worker']);
  });

  test('somente leitura: os únicos botões do console são os de ordenação', async ({ page }) => {
    await page.goto('/v3/painel/console');
    await expect(table(page)).toBeVisible();
    await expect(panel(page).getByRole('button')).toHaveCount(3);
    await expect(panel(page).locator('form, input, select, textarea')).toHaveCount(0);
    await expect(panel(page).getByRole('link', { name: 'Abrir no painel atual' })).toHaveAttribute('href', '/#operation-console');
  });

  test('/v3/painel/cotacoes mostra só a faixa de cotações', async ({ page }) => {
    await page.goto('/v3/painel/cotacoes');
    await expect(reading(quotes(page), 'Preço BTC / USD').locator('.reading__number')).toHaveText(`95${N}000`);
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('/v3/painel/estado: seção migrada, sem frota no stub = SEM FROTA, nada inventado', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/painel/estado');
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    await expect(page.locator('.estado__badge')).toHaveText('SEM FROTA');
    await expect(page.locator('.estado__card[data-key="attention"] .estado__value')).toHaveText('—');
    await expect(page.locator('.estado__card[data-key="lost"] .estado__value')).toHaveText('—');
    await expect(page.getByRole('heading', { name: 'Evidência da operação' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'abrir diagnóstico' })).toHaveAttribute('href', '/v3/equipamentos/telemetria');
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(writes).toEqual([]);
  });

  test('axe: console sem violações serious/critical (ao vivo, velho, sem conexão)', async ({ page, net }) => {
    await page.goto('/v3/painel/console');
    await expect(table(page)).toBeVisible();
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page), 'ao vivo').toEqual([]);

    net.mode = 'stale';
    await page.goto('/v3/painel/console');
    await expect(reading(kpis(page), 'Hashrate do worker').locator('.reading__state')).toHaveText('desatualizado');
    expect(await seriousAxeViolations(page), 'desatualizado').toEqual([]);

    net.mode = 'error';
    await page.goto('/v3/painel/console');
    await expect(page.getByRole('banner').getByText('sem conexão', { exact: true })).toBeVisible();
    expect(await seriousAxeViolations(page), 'sem conexão').toEqual([]);
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('console cabe em 375 px com um nome de worker longo, sem rolagem horizontal', async ({ page, net }) => {
    net.mutate = (body) => {
      body.all_workers.push({ id: 'e2e-3', name: LONG_NAME, hashrate: 512000000000000, lastSubmission: body.ts - 90 });
    };
    await page.goto('/v3/painel/console');
    await expect(row(page, LONG_NAME)).toBeVisible();

    const widths = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }));
    expect(widths.doc).toBeLessThanOrEqual(375);
    expect(widths.body).toBeLessThanOrEqual(375);
    const box = await table(page).boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    const clipped = await page.$$eval('.painel .reading__value, .wtable td, .wtable th', (els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    );
    expect(clipped).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});
