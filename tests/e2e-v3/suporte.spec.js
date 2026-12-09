/**
 * CYPHER65 War Room — E2E de /v3/suporte/suporte (#docs-support + texto do modal
 * #support-panel). Só texto: nenhuma chamada a /api/support-config nem a
 * /api/donations (o net.js falha o teste em qualquer API inesperada), nenhum
 * endereço na tela; apoiar = link para o painel atual.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const URL = '/v3/suporte/suporte';
const panel = (page) => page.getByRole('tabpanel');
const ADDRESS = /\b(bc1[a-z0-9]{8,}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|ln(bc|tb)[a-z0-9]{10,}|lnurl[a-z0-9]+)\b/i;

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

test.describe('desktop 1280', { tag: '@desktop' }, () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Suporte migrado: texto, link para apoiar no painel atual, nenhum endereço', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto(URL);
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    await expect(panel(page).getByRole('heading', { level: 2, name: 'Apoie o projeto' })).toBeVisible();
    await expect(panel(page).getByRole('heading', { level: 2, name: 'Como apoiar' })).toBeVisible();
    await expect(panel(page).getByRole('heading', { level: 2, name: 'Cypherpunks apoiam cypherpunks.' })).toBeAttached();
    await expect(panel(page).getByText('Lightning Network', { exact: true })).toBeVisible();
    await expect(panel(page).getByRole('link', { name: 'Apoiar pelo painel atual' })).toHaveAttribute('href', '/#docs-support');
    await expect(panel(page).locator('form, input, button, textarea')).toHaveCount(0);
    expect(await panel(page).textContent()).not.toMatch(ADDRESS);

    expect(writes).toEqual([]);
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('Suporte cabe em 375 px sem rolagem horizontal', async ({ page }) => {
    await page.goto(URL);
    await expect(panel(page).getByRole('link', { name: 'Apoiar pelo painel atual' })).toBeVisible();
    const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    expect(widths.doc).toBeLessThanOrEqual(375);
    expect(widths.body).toBeLessThanOrEqual(375);
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});
