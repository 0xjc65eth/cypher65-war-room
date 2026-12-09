/**
 * CYPHER65 War Room — E2E for the v3 Automações module (/v3/automacoes/*).
 * Read-only: worker/proximity/auto_pilot injected into /api/snapshot with
 * net.mutate (shapes of services/proximity.py and
 * services/snapshot_enrichment.py build_auto_pilot_context). The AI chat is a
 * link only. Fixture values are test data only.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

function withContext(body) {
  body.worker.hashrate = 1.25e12;
  body.worker.bestDifficulty = 4.5e9;
  body.proximity = { chance_per_share_raw: 4.5e9, chance_per_share_pct: 0.0000375 };
  body.auto_pilot = { peak_hashrate_7d: 0, automation_preview: [], armed: false, temp_high_c: 80 };
}

function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

const reading = (page, label) => page.locator('.automacoes .reading').filter({ has: page.locator('.reading__label', { hasText: label }) });

test.describe('desktop', { tag: '@desktop' }, () => {
  test('assistente: explicação + link, contexto do snapshot e Auto-Pilot só leitura', async ({ page, net }) => {
    net.mutate = withContext;
    const writes = trackWrites(page);
    await page.goto('/v3/automacoes/assistente');
    await expect(page.getByRole('heading', { name: 'Assistente de mineração', level: 2 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Conversar com o assistente no painel atual' })).toHaveAttribute('href', '/#ai-operator-panel');
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(reading(page, 'Estado').locator('.reading__number')).toHaveText('MINERANDO');
    await expect(reading(page, 'Hashrate').first().locator('.reading__value')).toHaveText('1,25 TH/s');
    await expect(reading(page, 'Chance por share').locator('.reading__value')).toHaveText('0,003750 %');
    await expect(reading(page, 'Chance por share')).toContainText('estimativa estatística');
    await expect(page.locator('.automacoes__armed')).toContainText('DESARMADO');
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/#ai-operator-panel');
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(writes).toEqual([]);
  });

  test('tenant nomeado: Auto-Pilot e worker como dado do operador', async ({ page, net }) => {
    net.mutate = (body) => {
      delete body.worker;
      delete body.all_workers;
      body.tenant_scope = 'e2e-tenant';
      body.data_scope = 'global_public+tenant_fleet';
    };
    await page.goto('/v3/automacoes/assistente');
    await expect(page.locator('.automacoes__armed')).toContainText('dado do operador');
    await expect(reading(page, 'Estado')).toContainText('dado do operador');
  });

  test('snapshot fora do ar: erro explícito, link do assistente continua', async ({ page, net }) => {
    net.mode = 'error';
    await page.goto('/v3/automacoes/assistente');
    await expect(page.getByText(/Não foi possível ler o snapshot/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Conversar com o assistente no painel atual' })).toBeVisible();
  });

  test('orientações e simulação continuam no painel atual', async ({ page }) => {
    for (const s of ['orientacoes', 'simulacao']) {
      await page.goto(`/v3/automacoes/${s}`);
      await expect(page.getByText('Ainda no painel atual')).toBeVisible();
    }
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('assistente cabe em 375 px sem rolagem horizontal', async ({ page, net }) => {
    net.mutate = withContext;
    await page.goto('/v3/automacoes/assistente');
    await expect(page.locator('.automacoes__armed')).toBeVisible();
    const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    expect(widths.doc).toBeLessThanOrEqual(375);
    expect(widths.body).toBeLessThanOrEqual(375);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});
