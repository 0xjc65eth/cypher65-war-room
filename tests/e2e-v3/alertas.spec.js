/**
 * CYPHER65 War Room — E2E for the read-only Alertas view (/v3/alertas).
 *
 * Flask-served /v3 under the strict CSP (withCspGuard fails on any violation).
 * Every request is intercepted: /api/snapshot (shell), /api/alerts and
 * /api/alerts/history from inline fixtures; anything else fails the test.
 * Selectors from `frontend` (web/src/alerts/AlertsView.tsx):
 *   feed header  role=group "Estado do feed de alertas"; its role=status holds exactly
 *                CARREGANDO | FEED ATIVO | SEM CONEXÃO | FALHA NA CONSULTA | SEM AUTORIZAÇÃO
 *   filters      role=group "Filtros de alertas": radios Ativos/Histórico, comboboxes
 *                Severidade (all|crit|warn|info|gold|ok|other) and Dispositivo
 *   lists        role=list "Alertas ativos" / "Histórico de alertas"
 *   summary      role=region "Resumo dos alertas"
 * Fixture values are test data only.
 */
import { test as base, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { withCspGuard } from './support/csp-guard.js';

const AXE_SOURCE = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');
const SNAPSHOT = JSON.parse(readFileSync(new URL('./fixtures/snapshot-fresh.json', import.meta.url), 'utf8'));
const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);
const ROUTE = '/v3/alertas';

const nowSec = () => Math.floor(Date.now() / 1000);

function activeBody() {
  const now = nowSec();
  return JSON.stringify({
    alerts: [
      { id: 11, ts: now - 120, severity: 'CRIT', category: 'thermal', message: 'e2e-rig-a: ASIC 80.1 °C acima de 75 °C', device_id: 'e2e-rig-a' },
      { id: 12, ts: now - 600, severity: 'WARN', category: 'hashrate', message: 'e2e-rig-b: hashrate abaixo do esperado', device_id: 'e2e-rig-b' },
      { id: 13, ts: now - 1800, severity: 'INFO', category: 'pool', message: 'pool e2e trocou de dificuldade', device_id: null },
    ],
  });
}

function historyBody() {
  const now = nowSec();
  return JSON.stringify({
    history: [
      { id: 21, ts: now - 3600, alert_type: 'high_temperature', device_id: 'e2e-rig-a', severity: 'CRIT', action_taken: 'notified' },
      { id: 22, ts: now - 7200, alert_type: 'device_offline', device_id: 'e2e-rig-c', severity: 'WARN', action_taken: 'logged' },
    ],
  });
}

function snapshotBody() {
  const body = structuredClone(SNAPSHOT);
  delete body._comment;
  body.ts = nowSec();
  if (body.worker) body.worker.lastSubmission = body.ts - 20;
  for (const d of body.axe_fleet || []) d.ts = body.ts;
  return JSON.stringify(body);
}

const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body });

const test = withCspGuard(base).extend({
  net: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL).origin;
      // alertsStatus: 200 = fixture; 'abort' = network failure; other = HTTP error.
      const state = { unexpected: [], pageErrors: [], writes: [], alertsStatus: 200, hits: {} };
      const hit = (k) => (state.hits[k] = (state.hits[k] || 0) + 1);
      page.on('pageerror', (err) => state.pageErrors.push(String(err)));
      page.on('request', (req) => {
        if (!['GET', 'HEAD'].includes(req.method())) state.writes.push(`${req.method()} ${req.url()}`);
      });
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (FONT_HOSTS.has(url.hostname)) return route.abort();
        if (url.origin !== origin) {
          state.unexpected.push(url.href);
          return route.abort();
        }
        const p = url.pathname;
        if (p === '/api/snapshot') return json(route, snapshotBody());
        // A casca lê a saúde da frota para o selo da navegação: frota vazia honesta.
        if (p === '/api/axe-fleet/health') return json(route, '{"device_health":[],"fleet_stats":{}}');
        if (p === '/api/alerts' || p === '/api/alerts/history') {
          hit(p);
          expect(url.searchParams.get('limit')).toBe('200');
          if (state.alertsStatus === 'abort') return route.abort('connectionrefused');
          if (state.alertsStatus !== 200) return json(route, '{"error":"e2e"}', state.alertsStatus);
          return json(route, p === '/api/alerts' ? activeBody() : historyBody());
        }
        if (p.startsWith('/api/')) {
          state.unexpected.push(url.href);
          return json(route, '{}', 404);
        }
        if (p.startsWith('/v3') || p === '/favicon.ico') return route.continue();
        state.unexpected.push(url.href);
        return route.abort();
      });
      await use(state);
      expect(state.unexpected, 'requisições fora do permitido').toEqual([]);
      expect(state.pageErrors, 'erros de JS na página').toEqual([]);
      expect(state.writes, 'a vista é somente leitura').toEqual([]);
    },
    { auto: true },
  ],
});

const feed = (page) => page.getByRole('group', { name: 'Estado do feed de alertas' });
const feedState = (page) => feed(page).getByRole('status');
const filters = (page) => page.getByRole('group', { name: 'Filtros de alertas' });
const activeList = (page) => page.getByRole('list', { name: 'Alertas ativos' });
const historyList = (page) => page.getByRole('list', { name: 'Histórico de alertas' });
const severity = (page) => filters(page).getByRole('combobox', { name: /Severidade/ });
const device = (page) => filters(page).getByRole('combobox', { name: /Dispositivo/ });
const UTC_TS = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/;

async function seriousAxeViolations(page) {
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.evaluate(AXE_SOURCE);
  const report = await page.evaluate(() => window.axe.run(document, { preload: false }));
  expect(report.passes.length + report.violations.length).toBeGreaterThan(10);
  return report.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(({ id, impact, help, nodes }) => ({ id, impact, help, targets: nodes.map((n) => n.target.join(' ')) }));
}

test.describe('alertas', { tag: '@desktop' }, () => {
  test('ativos: feed ativo, somente leitura, linhas com severidade, horário UTC, idade e dispositivo', async ({ page }) => {
    await page.goto(ROUTE);
    await expect(feedState(page)).toHaveText('FEED ATIVO');
    await expect(feed(page)).toContainText('somente leitura');
    await expect(filters(page).getByRole('radio', { name: 'Ativos' })).toBeChecked();
    await expect(page.getByRole('region', { name: 'Resumo dos alertas' })).toContainText('3');

    const rows = activeList(page).getByRole('listitem');
    await expect(rows).toHaveCount(3);
    // mais recente primeiro
    await expect(rows.nth(0)).toContainText('CRÍTICO');
    await expect(rows.nth(0)).toContainText('e2e-rig-a');
    await expect(rows.nth(0)).toContainText('ASIC 80.1 °C acima de 75 °C');
    await expect(rows.nth(0)).toContainText(UTC_TS);
    await expect(rows.nth(0)).toContainText(/há 2 min/);
    await expect(rows.nth(1)).toContainText('ATENÇÃO');
    await expect(rows.nth(2)).toContainText('INFO');
  });

  test('filtros: severidade, dispositivo, nada corresponde → limpar filtros', async ({ page }) => {
    await page.goto(ROUTE);
    await expect(activeList(page).getByRole('listitem')).toHaveCount(3);

    await severity(page).selectOption('crit');
    await expect(activeList(page).getByRole('listitem')).toHaveCount(1);
    await expect(activeList(page)).toContainText('e2e-rig-a');

    await severity(page).selectOption('all');
    await device(page).selectOption('e2e-rig-b');
    await expect(activeList(page).getByRole('listitem')).toHaveCount(1);
    await expect(activeList(page)).toContainText('hashrate abaixo do esperado');

    await severity(page).selectOption('crit'); // rig-b não tem CRIT
    await expect(page.getByText('Nenhum alerta corresponde aos filtros.')).toBeVisible();
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(activeList(page).getByRole('listitem')).toHaveCount(3);
  });

  test('histórico: lista própria com tipo e ação', async ({ page, net }) => {
    await page.goto(ROUTE);
    await expect(feedState(page)).toHaveText('FEED ATIVO');
    await filters(page).getByRole('radio', { name: 'Histórico' }).check();
    const rows = historyList(page).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('tipo high_temperature · ação notified');
    await expect(rows.nth(1)).toContainText('tipo device_offline · ação logged');
    await expect(rows.nth(0)).toContainText(UTC_TS);
    await expect(activeList(page)).toHaveCount(0);
    expect(net.hits['/api/alerts/history']).toBeGreaterThan(0);
  });

  test('401: SEM AUTORIZAÇÃO e aviso de sessão, nenhuma linha inventada', async ({ page, net }) => {
    net.alertsStatus = 401;
    await page.goto(ROUTE);
    await expect(feedState(page)).toHaveText('SEM AUTORIZAÇÃO');
    await expect(page.getByRole('alert')).toContainText('Sessão expirada ou ausente');
    await expect(activeList(page)).toHaveCount(0);
    expect(net.hits['/api/alerts']).toBe(1); // 401 não é repetido (retryUnlessAuth)
  });

  test('falha de rede antes de qualquer leitura: FALHA NA CONSULTA, sem lista', async ({ page, net }) => {
    net.alertsStatus = 'abort';
    await page.goto(ROUTE);
    await expect(feedState(page)).toHaveText('FALHA NA CONSULTA', { timeout: 15000 });
    await expect(page.getByRole('alert')).toContainText('Não foi possível consultar /api/alerts');
    await expect(activeList(page)).toHaveCount(0);
  });

  test('perda de conexão depois de ler: SEM CONEXÃO + "última leitura", linhas mantidas', async ({ page, net }) => {
    test.setTimeout(90000);
    await page.goto(ROUTE);
    await expect(activeList(page).getByRole('listitem')).toHaveCount(3);
    net.alertsStatus = 500; // próximo poll (15 s) + 1 nova tentativa
    await expect(feedState(page)).toHaveText('SEM CONEXÃO', { timeout: 45000 });
    await expect(feed(page)).toContainText('última leitura');
    await expect(activeList(page).getByRole('listitem')).toHaveCount(3);
  });

  test('axe: alertas sem violações serious/critical (ativos, histórico, 401)', async ({ page, net }) => {
    await page.goto(ROUTE);
    await expect(activeList(page).getByRole('listitem')).toHaveCount(3);
    expect(await seriousAxeViolations(page), 'ativos').toEqual([]);
    await filters(page).getByRole('radio', { name: 'Histórico' }).check();
    await expect(historyList(page).getByRole('listitem')).toHaveCount(2);
    expect(await seriousAxeViolations(page), 'histórico').toEqual([]);
    net.alertsStatus = 401;
    await page.reload();
    await expect(feedState(page)).toHaveText('SEM AUTORIZAÇÃO');
    expect(await seriousAxeViolations(page), '401').toEqual([]);
  });
});

test.describe('alertas mobile 375×812', { tag: '@mobile' }, () => {
  test('sem rolagem horizontal com filtros e lista', async ({ page }) => {
    await page.goto(ROUTE);
    await expect(activeList(page).getByRole('listitem')).toHaveCount(3);
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.body.scrollWidth]);
    expect(Math.max(...widths)).toBeLessThanOrEqual(375);
  });
});
