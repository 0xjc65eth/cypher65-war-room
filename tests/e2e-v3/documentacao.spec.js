/**
 * CYPHER65 War Room — E2E de /v3/documentacao/documentacao (guia estático,
 * #section-docs do painel atual). Nenhuma API além das da casca; a busca roda
 * no navegador; a avaliação por seção e o apoio são links para o painel atual.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const URL = '/v3/documentacao/documentacao';
const TITLES = [
  '1 · Visão geral', '2 · Visão da frota', '3 · Saúde do dispositivo', '4 · Modelo de bloco', '5 · Mercado de hashrate',
  '6 · Mineração ao vivo', '7 · Automações', '8 · Latência / ping', '9 · Alertas', '10 · Isolamento multiusuário',
  '11 · Apoie o projeto', '12 · Perguntas frequentes', '13 · Feedback e contribuição',
];

const panel = (page) => page.getByRole('tabpanel');
const index = (page) => page.getByRole('navigation', { name: 'Índice da documentação' });

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

test.describe('desktop 1280', { tag: '@desktop' }, () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('guia migrado: 13 títulos, índice por âncora, sem CSP nem axe serious', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto(URL);
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    await expect(panel(page).getByRole('heading', { level: 2, name: 'Axe Fleet · Guia' })).toBeVisible();
    for (const t of TITLES) await expect(panel(page).getByRole('heading', { level: 2, name: t, exact: true })).toBeAttached();
    await expect(index(page).getByRole('link')).toHaveCount(13);
    await expect(panel(page).getByText('Valores probabilísticos não representam prazo')).toBeVisible();

    await index(page).getByRole('link', { name: '12. Perguntas frequentes' }).click();
    await expect(page).toHaveURL(/#docs-faq$/);
    await expect(page.getByRole('heading', { name: '12 · Perguntas frequentes' })).toBeInViewport();

    await expect(panel(page).getByRole('link', { name: 'Apoiar pelo painel atual' })).toHaveAttribute('href', '/#docs-support');
    await expect(panel(page).getByRole('link', { name: 'Avaliar seções no painel atual' })).toHaveAttribute('href', '/#section-docs');
    await expect(panel(page).locator('form, textarea, button')).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('link direto com âncora rola até a subseção depois do carregamento', async ({ page }) => {
    await page.goto(`${URL}#docs-latency`);
    await expect(page.getByRole('heading', { name: '8 · Latência / ping' })).toBeInViewport();
  });

  test('busca filtra o índice (sem acento) e mostra o estado vazio', async ({ page }) => {
    await page.goto(URL);
    const box = page.getByLabel('Buscar na documentação');
    await box.fill('latencia');
    await expect(index(page).getByRole('link', { name: '8. Latência / ping' })).toBeVisible();
    await box.fill('saude cpu');
    await expect(index(page).getByRole('link')).toHaveCount(0);
    await box.fill('TAILSCALE');
    await expect(index(page).getByRole('link')).toHaveText(['12. Perguntas frequentes']);
    await expect(index(page).getByRole('status')).toHaveText('1 de 13 seções contêm “TAILSCALE”');
    await box.fill('xyzzy');
    await expect(index(page).getByRole('link')).toHaveCount(0);
    await expect(index(page).getByRole('status')).toHaveText('Nenhuma seção contém “xyzzy”. Tente outro termo.');
    await box.press('Enter');
    await expect(page).toHaveURL(/\/v3\/documentacao\/documentacao$/);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('guia cabe em 375 px sem rolagem horizontal', async ({ page }) => {
    await page.goto(URL);
    await expect(page.getByRole('heading', { name: '4 · Modelo de bloco' })).toBeAttached();
    await index(page).getByRole('link', { name: '4. Modelo de bloco' }).click();
    await expect(page.getByRole('heading', { name: '4 · Modelo de bloco' })).toBeInViewport();
    const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    expect(widths.doc).toBeLessThanOrEqual(375);
    expect(widths.body).toBeLessThanOrEqual(375);
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});
