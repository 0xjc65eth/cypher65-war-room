/**
 * CYPHER65 War Room — E2E de /v3/aprender/aprender (#learning-panel do painel
 * atual): whitepaper, biblioteca e patrocinador. Estático, sem API própria.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const URL = '/v3/aprender/aprender';
const panel = (page) => page.getByRole('tabpanel');
const index = (page) => page.getByRole('navigation', { name: 'Índice de Aprender' });

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

test.describe('desktop 1280', { tag: '@desktop' }, () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Aprender migrado: títulos, biblioteca, índice por âncora, sem CSP nem axe serious', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto(URL);
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    await expect(panel(page).getByRole('heading', { level: 2, name: 'Whitepaper do Bitcoin · o manifesto' })).toBeVisible();
    await expect(panel(page).getByRole('heading', { level: 2, name: 'Biblioteca · livros essenciais sobre Bitcoin' })).toBeAttached();
    await expect(panel(page).getByRole('heading', { level: 4 })).toHaveCount(13);
    await expect(panel(page).getByRole('heading', { level: 4, name: 'Mastering Bitcoin', exact: true })).toBeAttached();
    await expect(panel(page).getByRole('link', { name: /Ler o whitepaper completo/ })).toHaveAttribute('href', 'https://bitcoin.org/bitcoin.pdf');

    await index(page).getByRole('link', { name: 'Patrocinador' }).click();
    await expect(page).toHaveURL(/#learning-sponsor$/);
    await expect(page.getByRole('heading', { name: 'Patrocinador · x.barone.club' })).toBeInViewport();

    expect(writes).toEqual([]);
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('Aprender cabe em 375 px sem rolagem horizontal', async ({ page }) => {
    await page.goto(URL);
    await index(page).getByRole('link', { name: 'Biblioteca' }).click();
    await expect(page.getByRole('heading', { name: 'Biblioteca · livros essenciais sobre Bitcoin' })).toBeInViewport();
    const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    expect(widths.doc).toBeLessThanOrEqual(375);
    expect(widths.body).toBeLessThanOrEqual(375);
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});
