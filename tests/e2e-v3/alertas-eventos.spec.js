/**
 * CYPHER65 War Room — E2E de Alertas › Eventos / shares (/v3/alertas/eventos).
 *
 * Fonte: snapshot.highest_diffs (services/polling.py, API pública da pool),
 * injetado na fixture por net.mutate. Endereços são falsos (dados de teste).
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const FAKE_ADDR = 'bc1qe2etestaddressfakefakefake000000000';

function mutate(body) {
  body.highest_diffs = [
    { block_height: 900123, top_diff_address: FAKE_ADDR, difficulty: '12.5T', claimed: true, block_timestamp: body.ts - 3600 },
    { block_height: 900122, address: 'e2e-short', difficulty: 4500000000, claimed: false, block_timestamp: body.ts - 7200 },
  ];
}

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

test.describe('desktop', { tag: '@desktop' }, () => {
  test('/v3/alertas/eventos: tabela com os eventos da fixture', async ({ page, net }) => {
    net.mutate = mutate;
    const writes = trackWrites(page);
    await page.goto('/v3/alertas/eventos');
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    const table = page.getByRole('table');
    await expect(table.getByRole('row')).toHaveCount(3);
    const first = table.getByRole('row', { name: /#900123/ });
    await expect(first).toContainText('bc1qe2etes…000000');
    await expect(first).toContainText('12.50 T');
    await expect(first).toContainText('há 1 h');
    await expect(first).toContainText('sim');
    await expect(table.getByRole('row', { name: /#900122/ })).toContainText('4.50 G');
    await expect(page.locator('.al-ev__age')).toContainText('ao vivo');
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(writes).toEqual([]);
  });

  test('sem highest_diffs no snapshot: ausência explicada; snapshot com erro: texto próprio', async ({ page, net }) => {
    await page.goto('/v3/alertas/eventos');
    await expect(page.getByText('Eventos de dificuldade: ausentes no snapshot do servidor.')).toBeVisible();
    net.mode = 'error';
    await page.goto('/v3/alertas/eventos');
    await expect(page.getByText(/Não foi possível ler o snapshot/)).toBeVisible();
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('/v3/alertas/eventos cabe em 375 px sem rolagem horizontal', async ({ page, net }) => {
    net.mutate = mutate;
    await page.goto('/v3/alertas/eventos');
    await expect(page.getByRole('table')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
