/**
 * CYPHER65 War Room — E2E for the 3D fleet view at /v3/equipamentos/telemetria.
 *
 * Runs ONLY in the `chromium-webgl` project (playwright.v3.config.js, tag
 * @webgl): headless Chromium with WebGL — ANGLE/Metal on macOS, SwiftShader elsewhere
 * (SwiftShader currently starves rAF with this scene; see the project comment).
 * Served by the poller-free Flask server, so the real strict /v3 CSP applies
 * (Vite dev/preview do not send it). Every request is intercepted:
 * /api/snapshot, /api/axe-fleet/health, /api/axe-fleet/devices/<id>/chart-data
 * and /api/alerts come from fixtures; any other /api/* or external URL fails.
 * withCspGuard fails any test that triggers a CSP violation.
 *
 * Selector contract agreed with `anatomy` (3D view author):
 *   toggle      role=group "Visualização", buttons "2D" / "3D" with aria-pressed
 *               (testids mc-view-2d / mc-view-3d); 2D default; persisted in
 *               localStorage "v3.mc.view"
 *   container   [data-testid=fleet-3d], data-ready="true" after the first frame,
 *               data-picks='[{"id","x","y"}]' (CSS px relative to the canvas),
 *               canvas preserveDrawingBuffer; [data-testid=fleet-3d-scene] (canvas
 *               only) role=img, aria-label "Vista 3D: N máquinas, X nominal, Y em
 *               atenção, Z offline, W sem dados" — kept off the container so its
 *               buttons are not made presentational (axe nested-interactive)
 *   list        region "Máquinas (3D)": buttons with the same aria-label as the 2D
 *               matrix cells ("<name>: <STATE> (<issues>)"), aria-pressed
 *   overlay     role=region "Resumo 3D <name>" (testid fleet-3d-detail); the 2D
 *               DeviceDetail region "Máquina <name>" stays visible alongside
 *   fallback    role=status testid fleet-3d-fallback, "WebGL indisponível"
 *               (chunk/context failure: "Vista 3D falhou")
 *   demo        ?demo=1 → [data-testid=demo-badge] "DEMONSTRAÇÃO — dados fictícios"
 *               (one badge, above the canvas); demo REPLACES the fleet body with its
 *               own 3D panel (no 2D|3D toggle); ids/names start "demo-"; exit button
 *               "sair da demonstração"
 *   counts      on fleet-3d: data-pools, data-pool-links (drawn segments; one per
 *               device up to 40 machines), data-agent="alive|down|absent",
 *               data-agent-links (one per rack, always)
 *   signal loss on fleet-3d: data-frozen="true" + role=status testid fleet-3d-signal
 *               "última leitura · quadro há X"; scene stays mounted, animation frozen
 *
 * The 3D branch has landed (claude/v3-console-d). Every test here is expected to
 * pass; the "perda de sinal / sessão" group depends on anatomy's signal-loss hooks
 * and fails until that commit lands — intentionally NOT skipped.
 * Fixture values are test data only.
 */
import { test as base, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { withCspGuard } from './support/csp-guard.js';

const AXE_SOURCE = readFileSync(createRequire(import.meta.url).resolve('axe-core'), 'utf8');
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const SNAPSHOT = fixture('snapshot-fresh.json');
const HEALTH = fixture('fleet-health.json');
const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);
const ROUTE = '/v3/equipamentos/telemetria';

const NOMINAL = HEALTH.device_health[0]; // E2E Gamma Sala
const HOT = HEALTH.device_health[1]; // E2E Supra Quente (ATENÇÃO, temperatura alta)
const OFFLINE = HEALTH.device_health[2]; // E2E Ultra Garagem

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function healthBody({ agentAlive = true } = {}) {
  const body = structuredClone(HEALTH);
  delete body._comment;
  const now = nowSec();
  if (body.agent) {
    body.agent.last_seen = now - (body.agent._age_sec ?? 0);
    delete body.agent._age_sec;
    body.agent.alive = agentAlive;
  }
  for (const d of body.device_health) {
    const t = d.telemetry || {};
    if (typeof t._age_sec === 'number') {
      t.ts = now - t._age_sec;
      d.last_seen = t.ts;
    }
    delete t._age_sec;
  }
  return JSON.stringify(body);
}

function snapshotBody() {
  const body = structuredClone(SNAPSHOT);
  delete body._comment;
  body.ts = nowSec();
  if (body.worker) body.worker.lastSubmission = body.ts - 20;
  for (const d of body.axe_fleet || []) d.ts = body.ts;
  return JSON.stringify(body);
}

function chartBody(deviceId) {
  const now = nowSec();
  const device = HEALTH.device_health.find((d) => d.id === deviceId);
  const t = device?.telemetry || {};
  const ts = [now - 90, now - 60, now - 30];
  const keep = (v) => (typeof v === 'number' ? [v, v, v] : [null, null, null]);
  return JSON.stringify({
    device_id: deviceId,
    device_name: device?.name,
    count: ts.length,
    series: { ts, hashrate_hs: keep(t.hashrate_hs), temperature: keep(t.temperature), power_watts: keep(t.power_watts) },
  });
}

const ALERTS = () =>
  JSON.stringify({
    alerts: [{ id: 1, ts: nowSec() - 60, severity: 'WARN', message: `${HOT.name}: temperatura do ASIC 70.7 °C`, device_id: HOT.id }],
  });

const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body });

const test = withCspGuard(base).extend({
  /** No webgl: init script makes getContext('webgl'|'webgl2'|'experimental-webgl') return null. */
  noWebgl: [false, { option: true }],
  net: [
    async ({ page, baseURL, noWebgl }, use) => {
      const origin = new URL(baseURL).origin;
      // healthStatus: 200 = fixture; any other status answers {"error":"e2e"} (perda de sinal / sessão).
      const state = { unexpected: [], pageErrors: [], hits: {}, healthStatus: 200, agentAlive: true };
      const hit = (k) => (state.hits[k] = (state.hits[k] || 0) + 1);
      page.on('pageerror', (err) => state.pageErrors.push(String(err)));
      if (noWebgl) {
        await page.addInitScript(() => {
          const orig = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function getContext(type, ...rest) {
            if (/webgl/i.test(String(type))) return null;
            return orig.call(this, type, ...rest);
          };
          if (typeof OffscreenCanvas !== 'undefined') {
            const origOff = OffscreenCanvas.prototype.getContext;
            OffscreenCanvas.prototype.getContext = function getContext(type, ...rest) {
              if (/webgl/i.test(String(type))) return null;
              return origOff.call(this, type, ...rest);
            };
          }
        });
      }
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (FONT_HOSTS.has(url.hostname)) return route.abort();
        if (url.origin !== origin) {
          state.unexpected.push(url.href);
          return route.abort();
        }
        const p = url.pathname;
        if (p === '/api/snapshot') return hit('snapshot'), json(route, snapshotBody());
        if (p === '/api/axe-fleet/health') {
          hit('health');
          if (state.healthStatus !== 200) return json(route, '{"error":"e2e"}', state.healthStatus);
          return json(route, healthBody({ agentAlive: state.agentAlive }));
        }
        if (p === '/api/alerts') return hit('alerts'), json(route, ALERTS());
        const chart = p.match(/^\/api\/axe-fleet\/devices\/([^/]+)\/chart-data$/);
        if (chart) return hit('chart'), json(route, chartBody(decodeURIComponent(chart[1])));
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
    },
    { auto: true },
  ],
});

// ---- locators -------------------------------------------------------------
const viewGroup = (page) => page.getByRole('group', { name: 'Visualização' });
const viewBtn = (page, name) => viewGroup(page).getByRole('button', { name, exact: true });
const fleet3d = (page) => page.getByTestId('fleet-3d');
const scene3d = (page) => page.getByTestId('fleet-3d-scene'); // canvas-only role=img (pedido ao anatomy)
const matrix = (page) => page.getByRole('region', { name: 'Matriz da frota' });
const detail = (page, d) => page.getByRole('region', { name: `Máquina ${d.name}` });
const overlay = (page, d) => page.getByRole('region', { name: `Resumo 3D ${d.name}` });
const list3d = (page) => page.getByRole('region', { name: 'Máquinas (3D)' });
const cellLabel = (d, state, issues = '') => `${d.name}: ${state}${issues ? ` (${issues})` : ''}`;

async function openTelemetry(page, query = '') {
  const res = await page.goto(`${ROUTE}${query}`);
  expect(res.headers()['content-security-policy']).toContain("script-src 'self';");
  await expect(page.getByText('SINAL ADQUIRIDO')).toBeVisible();
}

async function switchTo3d(page) {
  await viewBtn(page, '3D').click();
  await expect(viewBtn(page, '3D')).toHaveAttribute('aria-pressed', 'true');
  await expect(fleet3d(page)).toHaveAttribute('data-ready', 'true', { timeout: 20000 });
}

/** Distinct colours / spread of the canvas as rendered on screen (no toDataURL, no deps). */
async function canvasPixelStats(page, canvas) {
  const png = (await canvas.screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const off = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = off.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const { data } = ctx.getImageData(0, 0, bmp.width, bmp.height);
    const colours = new Set();
    let min = 255 * 3;
    let max = 0;
    for (let i = 0; i < data.length; i += 4 * 7) {
      const sum = data[i] + data[i + 1] + data[i + 2];
      colours.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      if (sum < min) min = sum;
      if (sum > max) max = sum;
    }
    return { width: bmp.width, height: bmp.height, colours: colours.size, spread: max - min };
  }, png);
}

/** Screen position of a device from data-picks, once two reads 300 ms apart agree (throttle ~150 ms). */
async function stablePick(page, deviceId) {
  const read = async () => {
    const picks = JSON.parse((await fleet3d(page).getAttribute('data-picks')) || '[]');
    return picks.find((p) => p.id === deviceId) ?? null;
  };
  let last = null;
  await expect
    .poll(
      async () => {
        const cur = await read();
        const same = cur && last && Math.abs(cur.x - last.x) < 1 && Math.abs(cur.y - last.y) < 1;
        last = cur;
        return Boolean(same);
      },
      { intervals: [300], timeout: 10000, message: `data-picks sem posição estável para ${deviceId}` },
    )
    .toBe(true);
  return last;
}

async function seriousAxeViolations(page) {
  // preload:false — o preload de CSSOM do axe buscaria o Google Fonts e violaria connect-src.
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.evaluate(AXE_SOURCE);
  const report = await page.evaluate(() => window.axe.run(document, { preload: false }));
  expect(report.passes.length + report.violations.length).toBeGreaterThan(10);
  return report.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(({ id, impact, help, nodes }) => ({ id, impact, help, targets: nodes.map((n) => n.target.join(' ')) }));
}

/** Click the device on the canvas using the container's data-picks (screen coords). */
async function clickDeviceOnCanvas(page, deviceId) {
  const canvas = fleet3d(page).locator('canvas');
  const target = await stablePick(page, deviceId);
  await canvas.click({ position: { x: target.x, y: target.y } });
}

async function expectOverlayValues(page, d) {
  const region = overlay(page, d);
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute('data-testid', 'fleet-3d-detail');
  // valores reais da fixture em pt-BR (hashrate 1.22e12 → "1,22 TH/s"; °C e W com uma casa)
  const br = (n, digits) => n.toFixed(digits).replace('.', ',');
  const hs = br(d.telemetry.hashrate_hs / 1e12, 2);
  await expect(region).toContainText(new RegExp(`${hs}\\s*TH/s`));
  await expect(region).toContainText(br(d.telemetry.temperature, 1));
  await expect(region).toContainText(br(d.telemetry.power_watts, 1));
}

// ===========================================================================
// 2D (current base): must PASS now. Guards the default view and the fixtures.
// ===========================================================================
test.describe('telemetria 2D', { tag: '@webgl' }, () => {
  test('ambiente: WebGL disponível no projeto chromium-webgl sob a CSP /v3', async ({ page }) => {
    await openTelemetry(page);
    const gl = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const ctx = c.getContext('webgl2') || c.getContext('webgl');
      if (!ctx) return null;
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
      return { version: ctx.getParameter(ctx.VERSION), renderer: dbg ? ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a' };
    });
    expect(gl, 'WebGL indisponível no runner: confira os launchOptions do projeto').not.toBeNull();
  });

  test.describe('sem WebGL (init script)', () => {
    test.use({ noWebgl: true });
    test('o desligamento de WebGL do teste funciona', async ({ page }) => {
      await openTelemetry(page);
      expect(await page.evaluate(() => document.createElement('canvas').getContext('webgl2'))).toBeNull();
      await expect(matrix(page)).toBeVisible();
    });
  });

  test('2D é o padrão: matriz com estados escritos e detalhe com valores da fixture', async ({ page, net }) => {
    await openTelemetry(page);
    await expect(matrix(page)).toBeVisible();
    await expect(matrix(page).getByRole('button', { name: cellLabel(HOT, 'ATENÇÃO', 'temperatura alta') })).toBeVisible();
    await expect(matrix(page).getByRole('button', { name: cellLabel(OFFLINE, 'OFFLINE') })).toBeVisible();
    await expect(fleet3d(page)).toBeHidden(); // desmontado ou escondido, nunca visível em 2D
    await matrix(page).getByRole('button', { name: cellLabel(HOT, 'ATENÇÃO', 'temperatura alta') }).click();
    await expect(detail(page, HOT)).toContainText(HOT.model);
    expect(net.hits.health).toBeGreaterThan(0);
    expect(net.hits.alerts).toBeGreaterThan(0);
  });
});

// ===========================================================================
// 3D view (landed on claude/v3-console-d): all expected to pass.
// ===========================================================================
test.describe('telemetria 3D', { tag: '@webgl' }, () => {
  // Sem movimento ocioso: data-picks estável para os cliques no canvas.
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('toggle 2D|3D: 2D por padrão; 3D desenha um canvas não uniforme sob a CSP', async ({ page, csp }) => {
    await openTelemetry(page);
    await expect(viewBtn(page, '2D')).toHaveAttribute('aria-pressed', 'true');
    await expect(viewBtn(page, '3D')).toHaveAttribute('aria-pressed', 'false');
    await expect(matrix(page)).toBeVisible();

    await switchTo3d(page);
    const canvas = fleet3d(page).locator('canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box.width).toBeGreaterThan(200);
    expect(box.height).toBeGreaterThan(150);
    const px = await canvasPixelStats(page, canvas);
    expect(px.colours, `canvas uniforme: ${JSON.stringify(px)}`).toBeGreaterThan(8);
    expect(px.spread).toBeGreaterThan(40);
    expect(csp.all()).toEqual([]);
  });

  test('clicar numa máquina no canvas seleciona e abre o detalhe com os valores reais', async ({ page }) => {
    await openTelemetry(page);
    await switchTo3d(page);
    await clickDeviceOnCanvas(page, HOT.id);
    await expectOverlayValues(page, HOT);
    await expect(overlay(page, HOT)).toContainText('ATENÇÃO');
    await expect(detail(page, HOT)).toContainText('temperatura alta'); // coluna direita compartilhada

    await clickDeviceOnCanvas(page, NOMINAL.id);
    await expectOverlayValues(page, NOMINAL);
  });

  test('estados offline/atenção expressos em texto e aria, não só cor', async ({ page }) => {
    await openTelemetry(page);
    await switchTo3d(page);
    await expect(scene3d(page)).toHaveAttribute('role', 'img');
    await expect(scene3d(page)).toHaveAttribute(
      'aria-label',
      'Vista 3D: 4 máquinas, 1 nominal, 1 em atenção, 1 offline, 1 sem dados',
    );
    const list = list3d(page);
    await expect(list.getByRole('button', { name: cellLabel(OFFLINE, 'OFFLINE') })).toBeAttached();
    await expect(list.getByRole('button', { name: cellLabel(HOT, 'ATENÇÃO', 'temperatura alta') })).toBeAttached();
    await expect(list.getByRole('button', { name: /E2E Nova Sem Dados: SEM DADOS/ })).toBeAttached();
    // overlay de uma máquina offline: estado em palavra e sem número inventado
    await list.getByRole('button', { name: cellLabel(OFFLINE, 'OFFLINE') }).focus(); // a lista pode ser só para leitor de tela
    await page.keyboard.press('Enter');
    await expect(overlay(page, OFFLINE)).toContainText('OFFLINE');
    await expect(overlay(page, OFFLINE)).toContainText('sem valor');
  });

  test('axe com 3D ativo e máquina selecionada: sem violações serious/critical', async ({ page, csp }) => {
    await openTelemetry(page);
    await switchTo3d(page);
    await clickDeviceOnCanvas(page, HOT.id);
    await expect(overlay(page, HOT)).toBeVisible();
    expect(csp.all()).toEqual([]);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('seleção feita em 3D continua ao voltar para 2D', async ({ page }) => {
    await openTelemetry(page);
    await switchTo3d(page);
    // Pela lista "Máquinas (3D)": com pools e agente na fixture, a máquina offline fica
    // oculta na câmera padrão (fora de data-picks); a seleção pela lista é o mesmo estado.
    await list3d(page).getByRole('button', { name: cellLabel(OFFLINE, 'OFFLINE') }).focus();
    await page.keyboard.press('Enter');
    await expect(overlay(page, OFFLINE)).toBeVisible();

    await viewBtn(page, '2D').click();
    await expect(viewBtn(page, '2D')).toHaveAttribute('aria-pressed', 'true');
    await expect(fleet3d(page)).toBeHidden();
    await expect(matrix(page).getByRole('button', { name: cellLabel(OFFLINE, 'OFFLINE') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(detail(page, OFFLINE)).toBeVisible();
  });

  test('teclado: lista acessível em 3D seleciona a máquina', async ({ page }) => {
    await openTelemetry(page);
    await switchTo3d(page);
    const btn = list3d(page).getByRole('button', { name: cellLabel(HOT, 'ATENÇÃO', 'temperatura alta') });
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(btn).toHaveAttribute('aria-pressed', 'true');
    await expectOverlayValues(page, HOT);
  });

  test('pools e agente local: a cena desenha os enlaces da fixture', async ({ page, net }) => {
    await openTelemetry(page);
    await switchTo3d(page);
    const v = fleet3d(page);
    await expect(v).toHaveAttribute('data-pools', '2'); // ckpool + braiins; a máquina sem pool não liga
    await expect(v).toHaveAttribute('data-pool-links', '3');
    await expect(v).toHaveAttribute('data-agent', 'alive');
    // Enlaces do agente são um por rack (layout.ts makeLinks perRack=true): as duas
    // agent_managed dividem o rack 0 → 1 enlace. A offline (não gerenciada) não liga.
    await expect(v).toHaveAttribute('data-agent-links', '1');

    // agente cai: o nó continua (há máquinas agent_managed), as ligações somem — sem inventar enlace
    net.agentAlive = false;
    await page.reload();
    await expect(viewBtn(page, '3D')).toHaveAttribute('aria-pressed', 'true');
    await expect(v).toHaveAttribute('data-ready', 'true', { timeout: 20000 });
    await expect(v).toHaveAttribute('data-agent', 'down');
    await expect(v).toHaveAttribute('data-agent-links', '0');
    await expect(v).toHaveAttribute('data-pool-links', '3');
  });

  test.describe('sem WebGL', () => {
    test.use({ noWebgl: true });
    test('pedir 3D sem WebGL cai em 2D com aviso', async ({ page }) => {
      await openTelemetry(page);
      // aceita tanto "botão 3D desabilitado" quanto "clicar e voltar para 2D"
      const btn3d = viewBtn(page, '3D');
      if (await btn3d.isEnabled()) await btn3d.click();
      const notice = page.getByTestId('fleet-3d-fallback');
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute('role', 'status');
      await expect(notice).toContainText('WebGL indisponível');
      await expect(viewBtn(page, '2D')).toHaveAttribute('aria-pressed', 'true');
      await expect(matrix(page)).toBeVisible();
      await expect(fleet3d(page).locator('canvas')).toHaveCount(0);
    });
  });

  test('?demo=1: selo DEMONSTRAÇÃO persistente, frota real nunca misturada, saída explícita', async ({ page }) => {
    await page.goto(`${ROUTE}?demo=1`);
    const badge = page.getByTestId('demo-badge');
    await expect(badge).toHaveCount(1);
    await expect(badge).toHaveText(/DEMONSTRAÇÃO — dados fictícios/);
    await expect(fleet3d(page)).toHaveAttribute('data-ready', 'true', { timeout: 20000 });

    // nenhuma máquina nem alerta reais na demonstração (o alerta real cita HOT.name)
    for (const d of HEALTH.device_health) await expect(page.getByText(d.name)).toHaveCount(0);
    const picks = JSON.parse((await fleet3d(page).getAttribute('data-picks')) || '[]');
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.filter((p) => !String(p.id).startsWith('demo-'))).toEqual([]);
    // máquinas fictícias também alcançáveis por teclado/leitor de tela (mesmo contrato da vista 3D real)
    await expect(page.getByRole('button', { name: /^demo-/ }).first()).toBeAttached();

    // selo persiste após interagir com a cena
    await fleet3d(page).locator('canvas').click({ position: { x: picks[0].x, y: picks[0].y } });
    await expect(badge).toBeVisible();

    await page.getByRole('button', { name: 'sair da demonstração' }).click();
    await expect(badge).toHaveCount(0);
    await expect(matrix(page).getByRole('button', { name: cellLabel(OFFLINE, 'OFFLINE') })).toBeVisible();
  });

  test('a escolha 3D persiste ao recarregar (localStorage v3.mc.view)', async ({ page }) => {
    await openTelemetry(page);
    await switchTo3d(page);
    await page.reload();
    await expect(page.getByText('SINAL ADQUIRIDO')).toBeVisible();
    await expect(viewBtn(page, '3D')).toHaveAttribute('aria-pressed', 'true');
    await expect(fleet3d(page)).toHaveAttribute('data-ready', 'true', { timeout: 20000 });
  });

  test.describe('mobile 390×844', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test('3D cabe na tela, sem rolagem horizontal, e o toque seleciona', async ({ page }) => {
      await openTelemetry(page);
      await switchTo3d(page);
      const box = await fleet3d(page).locator('canvas').boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390 + 1);
      const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.body.scrollWidth]);
      expect(Math.max(...widths)).toBeLessThanOrEqual(390);
      const px = await canvasPixelStats(page, fleet3d(page).locator('canvas'));
      expect(px.colours).toBeGreaterThan(8);

      const target = await stablePick(page, HOT.id);
      await fleet3d(page).locator('canvas').tap({ position: { x: target.x, y: target.y } });
      await expect(overlay(page, HOT)).toBeVisible();
    });
  });
});

// ===========================================================================
// Perda de sinal / sessão em 3D (red-team). Depends on anatomy's signal-loss
// hooks (data-frozen, fleet-3d-signal); fails until that commit lands — not skipped.
// Uses real time: /api/axe-fleet/health polls every 15 s (FLEET_POLL_MS) with one
// retry, so each transition takes ~16-17 s. No reduced motion here: the fans
// must be moving first, so "frozen" is a real observation.
// ===========================================================================
test.describe('telemetria 3D: perda de sinal e sessão', { tag: '@webgl' }, () => {
  test.describe.configure({ timeout: 120000 });

  /** Two canvas screenshots `ms` apart: equal bytes = no animation. */
  async function canvasChanges(page, ms) {
    const canvas = fleet3d(page).locator('canvas');
    const a = await canvas.screenshot({ animations: 'allow' });
    await page.waitForTimeout(ms);
    const b = await canvas.screenshot({ animations: 'allow' });
    return !a.equals(b);
  }

  test('health 500 em 3D: cena continua montada, diz "última leitura" e congela a animação', async ({ page, net }) => {
    await openTelemetry(page);
    await switchTo3d(page);
    const v = fleet3d(page);
    await expect(v).not.toHaveAttribute('data-frozen', 'true');
    // Com GPU (Metal) as ventoinhas giram com sinal ativo; em renderizador de software
    // (SwiftShader) a cena entra em modo econômico, sem animação — aí o teste de
    // congelamento abaixo é trivialmente verdadeiro, e fica anotado no relatório.
    const liveAnimates = await canvasChanges(page, 600);
    if (!liveAnimates) {
      test.info().annotations.push({ type: 'note', description: 'cena sem animação com sinal ativo (modo econômico)' });
    }

    net.healthStatus = 500;
    await expect(page.getByText('SINAL PERDIDO')).toBeVisible({ timeout: 40000 });
    await expect(v).toHaveAttribute('data-frozen', 'true');
    const signal = page.getByTestId('fleet-3d-signal');
    await expect(signal).toHaveAttribute('role', 'status');
    await expect(signal).toContainText(/última leitura · quadro há/);
    await expect(scene3d(page)).toHaveAttribute('aria-label', /última leitura/);
    await expect(page.getByText(/Vista 3D falhou/)).toHaveCount(0);
    await expect(v).toHaveAttribute('data-ready', 'true');
    // nenhuma animação depois de congelar (dá um quadro para assentar)
    await page.waitForTimeout(500);
    expect(await canvasChanges(page, 1200), 'a cena congelada não deveria animar').toBe(false);
    // os números da última leitura continuam, marcados como tal (sem zerar, sem inventar)
    await clickDeviceOnCanvas(page, HOT.id);
    await expect(overlay(page, HOT)).toContainText(/última leitura/);
    await expect(overlay(page, HOT)).toContainText(HOT.telemetry.temperature.toFixed(1).replace('.', ','));

    net.healthStatus = 200; // sinal volta: descongela
    await expect(page.getByText('SINAL ADQUIRIDO')).toBeVisible({ timeout: 40000 });
    await expect(v).not.toHaveAttribute('data-frozen', 'true');
  });

  test('health 401 → 200 em 3D: desmontagem fora do toggle não vira "Vista 3D falhou"; a cena volta', async ({
    page,
    net,
  }) => {
    await openTelemetry(page);
    await switchTo3d(page);

    net.healthStatus = 401;
    await expect(page.getByText('SEM AUTORIZAÇÃO')).toBeVisible({ timeout: 40000 });
    await expect(page.getByText(/Sessão expirada ou ausente/)).toBeVisible();
    await expect(fleet3d(page)).toHaveCount(0); // o ramo de sessão substitui o corpo
    await expect(page.getByTestId('fleet-3d-fallback')).toHaveCount(0);

    net.healthStatus = 200;
    await expect(page.getByText('SINAL ADQUIRIDO')).toBeVisible({ timeout: 40000 });
    await expect(viewBtn(page, '3D')).toHaveAttribute('aria-pressed', 'true');
    await expect(fleet3d(page)).toHaveAttribute('data-ready', 'true', { timeout: 20000 });
    await expect(page.getByText(/Vista 3D falhou/)).toHaveCount(0);
    await expect(page.getByTestId('fleet-3d-fallback')).toHaveCount(0);
    const px = await canvasPixelStats(page, fleet3d(page).locator('canvas'));
    expect(px.colours).toBeGreaterThan(8);
  });
});
