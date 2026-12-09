/**
 * CYPHER65 War Room — E2E for the v3 React shell (/v3).
 *
 * No external network: every request goes through one dispatching route.
 * - /api/snapshot is fulfilled from tests/e2e-v3/fixtures (ts set at request
 *   time, so fresh/stale never rot), or answered 500 for the outage case;
 * - Google Fonts (referenced by web/index.html) is aborted;
 * - same-origin /v3/* assets go to the local poller-free Flask server;
 * - anything else is recorded and fails the test in afterEach.
 * Fixture values are test data only.
 */
import { test as base, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { withCspGuard } from './support/csp-guard.js';

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve('axe-core'), 'utf8');
const FRESH = JSON.parse(readFileSync(new URL('./fixtures/snapshot-fresh.json', import.meta.url), 'utf8'));
const STALE = JSON.parse(readFileSync(new URL('./fixtures/snapshot-stale.json', import.meta.url), 'utf8'));

/** Idade do caso velho: bem acima de STALE_AFTER_SEC (150 s); "há 15 min" até 960 s. */
const STALE_AGE_SEC = 900;

/** Os 14 módulos de web/src/nav/registry.ts, na ordem da navegação lateral. */
const MODULES = [
  { id: 'painel', label: 'Painel' },
  { id: 'carteira', label: 'Carteira' },
  { id: 'equipamentos', label: 'Equipamentos' },
  { id: 'eventos', label: 'Eventos' },
  { id: 'analise', label: 'Análise' },
  { id: 'modelos', label: 'Modelos' },
  { id: 'hash-market', label: 'Hash Market' },
  { id: 'alugueis', label: 'Aluguéis' },
  { id: 'alertas', label: 'Alertas' },
  { id: 'automacoes', label: 'Automações' },
  { id: 'administracao', label: 'Administração' },
  { id: 'documentacao', label: 'Documentação' },
  { id: 'aprender', label: 'Aprender' },
  { id: 'suporte', label: 'Suporte' },
];

const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

function snapshotBody(fixture, ageSec) {
  const ts = Math.floor(Date.now() / 1000) - ageSec;
  const body = structuredClone(fixture);
  delete body._comment;
  body.ts = ts;
  if (body.worker) body.worker.lastSubmission = ts - 20;
  // Formato plano real do backend: cada equipamento traz o próprio ts.
  for (const device of body.axe_fleet || []) device.ts = ts;
  return JSON.stringify(body);
}

// withCspGuard: qualquer violação de CSP (evento ou console) reprova o teste (support/csp-guard.js).
const test = withCspGuard(base).extend({
  /** Controle da rede da página (auto: vale para todo teste): modo do snapshot + requisições inesperadas. */
  net: [async ({ page, baseURL }, use) => {
    const origin = new URL(baseURL).origin;
    const state = { mode: 'fresh', snapshotHits: 0, unexpected: [], pageErrors: [] };

    page.on('pageerror', (err) => state.pageErrors.push(String(err)));
    // window.__cspViolations vem do csp-guard (fixture auto `csp`).

    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (FONT_HOSTS.has(url.hostname)) return route.abort();
      if (url.origin !== origin) {
        state.unexpected.push(url.href);
        return route.abort();
      }
      if (url.pathname === '/api/snapshot') {
        state.snapshotHits += 1;
        if (state.mode === 'error') {
          return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"e2e"}' });
        }
        const [fixture, age] = state.mode === 'stale' ? [STALE, STALE_AGE_SEC] : [FRESH, 0];
        return route.fulfill({ status: 200, contentType: 'application/json', body: snapshotBody(fixture, age) });
      }
      // Telas que leem /api/alerts (Telemetria, Alertas): lista vazia honesta, sem inventar alerta.
      if (url.pathname === '/api/alerts') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"alerts":[]}' });
      }
      // A casca lê a saúde da frota para o selo da navegação: frota vazia honesta.
      if (url.pathname === '/api/axe-fleet/health') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"device_health":[],"fleet_stats":{}}' });
      }
      if (url.pathname === '/api/alerts/history') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"history":[]}' });
      }
      if (url.pathname.startsWith('/api/')) {
        state.unexpected.push(url.href);
        return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      }
      if (url.pathname.startsWith('/v3') || url.pathname === '/favicon.ico') return route.continue();
      state.unexpected.push(url.href);
      return route.abort();
    });

    await use(state);

    expect(state.unexpected, 'requisições fora do permitido').toEqual([]);
    expect(state.pageErrors, 'erros de JS na página').toEqual([]);
  }, { auto: true }],
});

const banner = (page) => page.getByRole('banner');
const strip = (page) => page.getByRole('region', { name: 'Estado da operação' });
const moduleNav = (page) => page.getByRole('navigation', { name: 'Módulos' });
const title = (page, name) => page.getByRole('heading', { level: 1, name, exact: true });

async function cspViolations(page) {
  return page.evaluate(() => window.__cspViolations);
}

async function seriousAxeViolations(page) {
  // CSP script-src 'self' bloqueia <script> injetado; page.evaluate roda pelo
  // DevTools protocol, fora da CSP, e mantém a política ativa na página.
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.evaluate(AXE_SOURCE);
  // preload: false — o preload de CSSOM do axe busca a folha do Google Fonts por XHR,
  // que connect-src 'self' bloqueia; o csp-guard reprovaria o teste por causa do axe, não da casca.
  const report = await page.evaluate(() => window.axe.run(document, { preload: false }));
  // Sanidade: o axe rodou de verdade (inclusive contraste), não um relatório vazio.
  expect(report.passes.length + report.violations.length).toBeGreaterThan(10);
  expect([...report.passes, ...report.violations, ...report.incomplete].map((r) => r.id)).toContain('color-contrast');
  return report.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(({ id, impact, help, nodes }) => ({ id, impact, help, targets: nodes.map((n) => n.target.join(' ')) }));
}

// Projetos escolhem pelos tags (playwright.v3.config.js): @desktop → chromium, @mobile → mobile-chrome.
test.describe('desktop', { tag: '@desktop' }, () => {
  test('/v3 redireciona para /v3/painel sob CSP estrita, sem violação', async ({ page, net }) => {
    const response = await page.goto('/v3');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-security-policy']).toContain("script-src 'self';");

    await expect(page).toHaveURL(/\/v3\/painel$/);
    await expect(title(page, 'Painel')).toBeVisible();
    await expect(banner(page).getByText('ao vivo')).toBeVisible();
    expect(net.snapshotHits).toBeGreaterThan(0);
    expect(await cspViolations(page)).toEqual([]);
  });

  test('cada um dos 14 módulos abre pela navegação lateral e mostra seu título', async ({ page, net }) => {
    await page.goto('/v3/painel');
    const nav = moduleNav(page);
    await expect(nav.getByRole('link')).toHaveCount(MODULES.length);

    for (const { id, label } of MODULES) {
      await nav.getByRole('link', { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/v3/${id}$`));
      await expect(title(page, label)).toBeVisible();
      await expect(nav.getByRole('link', { name: label, exact: true })).toHaveAttribute('aria-current', 'page');
    }
    expect(await cspViolations(page)).toEqual([]);
    expect(net.unexpected).toEqual([]);
  });

  test('Ctrl+K, "alert", Enter leva a /v3/alertas', async ({ page }) => {
    await page.goto('/v3/painel');
    await expect(title(page, 'Painel')).toBeVisible();

    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.type('alert');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/\/v3\/alertas(\/|$)/);
    await expect(dialog).toHaveCount(0);
    await expect(title(page, 'Alertas')).toBeVisible();
  });

  test('recarregar em /v3/equipamentos mantém a tela', async ({ page }) => {
    await page.goto('/v3/equipamentos');
    await expect(title(page, 'Equipamentos')).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/\/v3\/equipamentos$/);
    await expect(title(page, 'Equipamentos')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Frota', exact: true })).toHaveAttribute('aria-selected', 'true');
    expect(await cspViolations(page)).toEqual([]);
  });

  test('faixa ao vivo: temperatura máxima vem do push do equipamento (formato plano)', async ({ page }) => {
    await page.goto('/v3/painel');
    await expect(banner(page).getByText('ao vivo')).toBeVisible();
    await expect(strip(page).getByText('61,2', { exact: true })).toBeVisible();
    await expect(strip(page).getByText('Workers', { exact: true })).toBeVisible();
    await expect(strip(page).getByText('2', { exact: true })).toBeVisible();
  });

  test('snapshot velho: faixa mostra desatualizado e a idade', async ({ page, net }) => {
    net.mode = 'stale';
    await page.goto('/v3/painel');

    await expect(banner(page).getByText('desatualizado', { exact: true })).toBeVisible();
    await expect(banner(page).getByText('snapshot há 15 min')).toBeVisible();
    await expect(strip(page).getByText('Dados desatualizados')).toBeVisible();
    await expect(strip(page).getByText('há 15 min').first()).toBeVisible();
    await expect(strip(page).getByText('desatualizado', { exact: true }).first()).toBeVisible();
    await expect(strip(page).getByText('ao vivo', { exact: true })).toHaveCount(0);
    // equipamentos que pararam de enviar há 15 min não entram na temperatura máxima
    await expect(strip(page).getByText('61,2', { exact: true })).toHaveCount(0);
    // temperatura máxima + hashrate das máquinas (frota vazia no stub): ambos "sem valor", nunca 0
    await expect(strip(page).getByText('sem valor', { exact: true })).toHaveCount(2);
  });

  test('/api/snapshot com 500: sem conexão, nenhum número inventado', async ({ page, net }) => {
    net.mode = 'error';
    await page.goto('/v3/painel');

    await expect(banner(page).getByText('sem conexão', { exact: true })).toBeVisible();
    await expect(banner(page).getByText('nenhuma resposta recebida')).toBeVisible();
    await expect(strip(page).getByText('Sem conexão', { exact: true })).toBeVisible();
    // as 4 leituras do snapshot + hashrate das máquinas (frota vazia): todas "—"
    await expect(strip(page).getByText('—')).toHaveCount(5);
    await expect(strip(page).getByText('ao vivo', { exact: true })).toHaveCount(0);
    expect(net.snapshotHits).toBeGreaterThan(0);
  });

  test('axe: casca sem violações serious/critical (ao vivo, velho, sem conexão, ⌘K)', async ({ page, net }) => {
    await page.goto('/v3/painel');
    await expect(banner(page).getByText('ao vivo')).toBeVisible();
    // CSP conferida antes do axe (o csp-guard também confere o teste inteiro no teardown).
    expect(await cspViolations(page)).toEqual([]);
    expect(await seriousAxeViolations(page), 'ao vivo').toEqual([]);

    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await seriousAxeViolations(page), 'barra de comando aberta').toEqual([]);
    await page.keyboard.press('Escape');

    net.mode = 'stale';
    await page.goto('/v3/equipamentos/frota');
    await expect(banner(page).getByText('desatualizado', { exact: true })).toBeVisible();
    expect(await seriousAxeViolations(page), 'desatualizado').toEqual([]);

    net.mode = 'error';
    await page.goto('/v3/alertas');
    await expect(banner(page).getByText('sem conexão', { exact: true })).toBeVisible();
    expect(await seriousAxeViolations(page), 'sem conexão').toEqual([]);
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  test('navegação empilhada acima do conteúdo', async ({ page }) => {
    await page.goto('/v3/painel');
    await expect(title(page, 'Painel')).toBeVisible();

    const nav = await moduleNav(page).boundingBox();
    const main = await page.getByRole('main').boundingBox();
    expect(nav.y + nav.height).toBeLessThanOrEqual(main.y + 1);
    expect(nav.width).toBeGreaterThan(375 * 0.9);
    expect(main.width).toBeGreaterThan(375 * 0.9);
  });

  for (const state of ['fresh', 'stale', 'error']) {
    test(`sem rolagem horizontal em nenhum dos 14 módulos (${state})`, async ({ page, net }) => {
      net.mode = state;
      for (const { id, label } of MODULES) {
        await page.goto(`/v3/${id}`);
        await expect(title(page, label)).toBeVisible();
        await expect(banner(page).locator('.conn__state')).not.toHaveText('conectando');
        const widths = await page.evaluate(() => ({
          doc: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
        }));
        expect(widths.doc, `${id}: documentElement.scrollWidth`).toBeLessThanOrEqual(375);
        expect(widths.body, `${id}: body.scrollWidth`).toBeLessThanOrEqual(375);
      }
    });
  }

  test('axe em 375 px: sem violações serious/critical', async ({ page }) => {
    await page.goto('/v3/equipamentos');
    await expect(banner(page).getByText('ao vivo')).toBeVisible();
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('valores da faixa não são cortados em 375 px', async ({ page }) => {
    await page.goto('/v3/painel');
    await expect(banner(page).getByText('ao vivo')).toBeVisible();
    const clipped = await page.$$eval('.strip .reading__value', (els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent),
    );
    expect(clipped).toEqual([]);
  });
});
