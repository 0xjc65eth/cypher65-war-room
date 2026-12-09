/**
 * CYPHER65 War Room — E2E for the v3 Administração module (/v3/administracao/*).
 * Read-only: every /api/admin/* report comes from support/stubs/administracao.js
 * (shapes of routes/admin_routes.py). A 403 from the operator gate becomes an
 * explicit SEM AUTORIZAÇÃO state. Fixture values are test data only.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const ADMIN_PATHS = [
  '/api/admin/sessions',
  '/api/admin/pool-metrics',
  '/api/admin/error-rate',
  '/api/admin/degradation-rate',
  '/api/admin/conversion',
  '/api/admin/docs-feedback',
  '/api/admin/analytics',
  '/api/admin/rentals/accepted-recos',
];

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

const kpi = (page, block, key) => page.locator(`[data-block="${block}"] [data-key="${key}"] .admin__value`);

test.describe('desktop', { tag: '@desktop' }, () => {
  test('administração: pool, tendência, erros, degradação, funil e docs', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/administracao/administracao');
    await expect(page.getByRole('heading', { name: 'Administração', level: 2 })).toBeVisible();
    await expect(kpi(page, 'pool', 'sessions')).toHaveText('3');
    await expect(kpi(page, 'pool', 'pps')).toHaveText('0,250');
    await expect(kpi(page, 'pool', 'workers')).toHaveText('4/8');
    await expect(kpi(page, 'pool', 'uptime')).toHaveText('2,0 h');
    await expect(page.getByRole('img', { name: /Sessões ativas: 3 pontos/ })).toBeVisible();
    await expect(kpi(page, 'errors', 'total')).toHaveText('5');
    await expect(kpi(page, 'errors', 'sentry')).toHaveText('desligado (self-host)');
    await expect(page.getByRole('table', { name: /Erros: mais recentes/ })).toContainText('req-teste-1');
    await expect(kpi(page, 'degradation', 'state')).toHaveText('ok');
    await expect(page.locator('[data-block="degradation"]')).toContainText('zero é o estado saudável');
    await expect(kpi(page, 'funnel', 'paywall-modal')).toHaveText('80,0 %');
    await expect(kpi(page, 'funnel', 'ltv')).toHaveText('US$ 54,00');
    await expect(page.locator('[data-block="funnel"] .admin__alert')).toContainText('monte_carlo = 75,0 % dos paywalls');
    await expect(page.getByRole('table', { name: /Votos por seção/ })).toContainText('75,0 %');
    await expect(page.locator('[data-block="docs"]')).toContainText('Como exporto o histórico?');
    await expect(page.locator('.admin__source').first()).toContainText('fonte: /api/admin/sessions');
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/#admin-panel');
    await assertClean(page, writes);
  });

  test('analytics: KPIs, uso por módulo e saída no boot', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/administracao/analytics');
    await expect(page.getByRole('heading', { name: 'Uso do beta (30 dias)', level: 2 })).toBeVisible();
    await expect(kpi(page, 'analytics', 'boots')).toHaveText('10');
    await expect(kpi(page, 'analytics', 'dau')).toHaveText('3');
    await expect(kpi(page, 'analytics', 'top')).toHaveText('painel');
    const table = page.getByRole('table', { name: /Detalhes de uso por módulo/ });
    await expect(table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'painel' }) })).toContainText('10 min');
    await expect(page.locator('[data-key="dropoff"]')).toContainText('6 de 10 boots navegaram (60,0 %)');
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/#admin-analytics');
    await assertClean(page, writes);
  });

  test('auditoria: decisões, filtro local, semanas e auto-exclusões', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/administracao/auditoria');
    await expect(page.getByRole('heading', { name: 'Auditoria de recomendações aceitas', level: 2 })).toBeVisible();
    const table = page.getByRole('table', { name: /Decisões aceitas/ });
    await expect(table.getByRole('row')).toHaveCount(3);
    await expect(table).toContainText('MELHOROU');
    await expect(table).toContainText('41,5 %');
    await page.getByLabel('Veredito').selectOption('worse');
    await expect(table.getByRole('row')).toHaveCount(2);
    await expect(table).toContainText('Rig de teste 2');
    await expect(page.locator('[data-block="audit"]')).toContainText('entrega abaixo do piso');
    await expect(page.locator('[data-block="audit"]')).toContainText('piso D · mín 3');
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/#admin-audit');
    await assertClean(page, writes);
  });

  test('403 do gate do operador: SEM AUTORIZAÇÃO explícito, sem números', async ({ page, net }) => {
    for (const p of ADMIN_PATHS) net.override[p] = () => ({ status: 403, body: { error: 'admin access required' } });
    for (const s of ['administracao', 'analytics', 'auditoria']) {
      await page.goto(`/v3/administracao/${s}`);
      await expect(page.getByText(/SEM AUTORIZAÇÃO · estes relatórios só respondem na máquina do operador/)).toBeVisible();
      await expect(page.getByRole('link', { name: 'Entrar no painel' })).toHaveAttribute('href', '/');
      await expect(page.locator('.admin__kpis')).toHaveCount(0);
    }
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('relatório fora do ar: erro só no bloco afetado', async ({ page, net }) => {
    net.override['/api/admin/error-rate'] = () => ({ status: 500, body: { error: 'e2e' } });
    await page.goto('/v3/administracao/administracao');
    await expect(page.locator('[data-block="errors"]')).toContainText('Não foi possível ler este relatório');
    await expect(kpi(page, 'pool', 'sessions')).toHaveText('3');
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('administração cabe em 375 px sem rolagem horizontal da página', async ({ page }) => {
    for (const s of ['administracao', 'analytics', 'auditoria']) {
      await page.goto(`/v3/administracao/${s}`);
      await expect(page.locator('.admin__source').first()).toBeVisible();
      const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
      expect(widths.doc, s).toBeLessThanOrEqual(375);
      expect(widths.body, s).toBeLessThanOrEqual(375);
      expect(await seriousAxeViolations(page)).toEqual([]);
    }
  });
});
