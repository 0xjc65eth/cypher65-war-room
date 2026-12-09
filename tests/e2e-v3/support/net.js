/**
 * CYPHER65 War Room — shared network guard for the v3 E2E specs (/v3).
 *
 * No external network: every request goes through one dispatching route.
 * - /api/snapshot is fulfilled from tests/e2e-v3/fixtures (ts set at request
 *   time, so fresh/stale never rot), or answered 500 for the outage case;
 * - Google Fonts (referenced by web/index.html) is aborted;
 * - same-origin /v3/* assets go to the local poller-free Flask server;
 * - anything else is recorded and fails the test in afterEach.
 * Fixture values are test data only. Not a spec file (no .spec.js suffix).
 */
import { test as base, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve('axe-core'), 'utf8');
const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));
export const FRESH = fixture('snapshot-fresh.json');
export const STALE = fixture('snapshot-stale.json');

/** Idade do caso velho: bem acima de STALE_AFTER_SEC (150 s); "há 15 min" até 960 s. */
export const STALE_AGE_SEC = 900;

/** Idade da última share de cada worker de all_workers, por posição (s antes do ts). */
export const WORKER_SHARE_AGES = [20, 400];

const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

export function snapshotBody(fixtureBody, ageSec, mutate) {
  const ts = Math.floor(Date.now() / 1000) - ageSec;
  const body = structuredClone(fixtureBody);
  delete body._comment;
  body.ts = ts;
  if (body.worker) body.worker.lastSubmission = ts - 20;
  (body.all_workers || []).forEach((w, i) => {
    w.lastSubmission = ts - (WORKER_SHARE_AGES[i] ?? 60 * (i + 1));
  });
  // Formato plano real do backend: cada equipamento traz o próprio ts.
  for (const device of body.axe_fleet || []) device.ts = ts;
  if (mutate) mutate(body);
  return JSON.stringify(body);
}

/**
 * Stubs por módulo: cada arquivo support/stubs/<modulo>.js exporta
 * `default { '/api/caminho': resposta }`, onde resposta é um objeto JSON
 * (200) ou uma função `({ url, state }) => ({ status, body })`. Assim cada
 * módulo traz os próprios stubs sem editar este arquivo. Vazio/ausente = sem
 * dados (nada inventado). Um caminho repetido entre módulos é erro.
 * `state.override[path]` (por teste) tem prioridade sobre o stub do módulo.
 */
const STUB_DIR = new URL('./stubs/', import.meta.url);
const MODULE_STUBS = {};
for (const file of readdirSync(STUB_DIR).filter((f) => f.endsWith('.js')).sort()) {
  const table = (await import(new URL(file, STUB_DIR).href)).default || {};
  for (const [path, reply] of Object.entries(table)) {
    if (path in MODULE_STUBS) throw new Error(`stub duplicado ${path} em stubs/${file}`);
    MODULE_STUBS[path] = reply;
  }
}

function stubReply(reply, ctx) {
  const out = typeof reply === 'function' ? reply(ctx) : { status: 200, body: reply };
  const body = typeof out.body === 'string' ? out.body : JSON.stringify(out.body ?? {});
  return { status: out.status ?? 200, contentType: 'application/json', body };
}

export const test = base.extend({
  /**
   * Controle da rede da página (auto: vale para todo teste): modo do snapshot,
   * mutação opcional do corpo (net.mutate) e requisições inesperadas.
   */
  net: [async ({ page, baseURL }, use) => {
    const origin = new URL(baseURL).origin;
    const state = { mode: 'fresh', mutate: null, snapshotHits: 0, unexpected: [], pageErrors: [], override: {} };

    page.on('pageerror', (err) => state.pageErrors.push(String(err)));
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push({ directive: e.violatedDirective, blocked: e.blockedURI });
      });
    });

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
        const [body, age] = state.mode === 'stale' ? [STALE, STALE_AGE_SEC] : [FRESH, 0];
        return route.fulfill({ status: 200, contentType: 'application/json', body: snapshotBody(body, age, state.mutate) });
      }
      // Shell D: frota e alertas do tenant. Vazios = sem máquinas, sem alertas (nada inventado).
      if (url.pathname === '/api/axe-fleet/health') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"device_health":[],"fleet_stats":{}}' });
      }
      if (url.pathname === '/api/alerts') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"alerts":[]}' });
      }
      if (url.pathname === '/api/alerts/history') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"history":[]}' });
      }
      const stub = state.override[url.pathname] ?? MODULE_STUBS[url.pathname];
      if (stub !== undefined) return route.fulfill(stubReply(stub, { url, state }));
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

export { expect };

export async function cspViolations(page) {
  return page.evaluate(() => window.__cspViolations);
}

export async function seriousAxeViolations(page) {
  // CSP script-src 'self' bloqueia <script> injetado; page.evaluate roda pelo
  // DevTools protocol, fora da CSP, e mantém a política ativa na página.
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.evaluate(AXE_SOURCE);
  const report = await page.evaluate(() => window.axe.run(document));
  // Sanidade: o axe rodou de verdade (inclusive contraste), não um relatório vazio.
  expect(report.passes.length + report.violations.length).toBeGreaterThan(10);
  expect([...report.passes, ...report.violations, ...report.incomplete].map((r) => r.id)).toContain('color-contrast');
  return report.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(({ id, impact, help, nodes }) => ({ id, impact, help, targets: nodes.map((n) => n.target.join(' ')) }));
}
