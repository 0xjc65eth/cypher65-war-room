/**
 * CYPHER65 War Room — E2E for the v3 Equipamentos sections (somente leitura).
 * Snapshot and the empty /api/axe-fleet/health come from ./support/net.js; the
 * other routes from ./support/stubs/equipamentos.js. Fixture values are test
 * data only.
 */
import { cspViolations, expect, seriousAxeViolations, test } from './support/net.js';

const N = ' ';

/** Falha se a página fizer qualquer requisição que muda estado. */
function trackWrites(page) {
  const writes = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.method() !== 'HEAD') writes.push(`${req.method()} ${req.url()}`);
  });
  return writes;
}

async function checkClean(page, writes) {
  await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
  expect(await cspViolations(page)).toEqual([]);
  expect(await seriousAxeViolations(page)).toEqual([]);
  expect(writes).toEqual([]);
}

const reading = (page, label) =>
  page.locator('.reading').filter({ has: page.locator('.reading__label', { hasText: label }) });

/** Frota com dois equipamentos (forma de axe_fleet/routes.py fleet_health). */
function fleetBody() {
  const t = Math.floor(Date.now() / 1000);
  return {
    fleet_stats: {
      total_devices: 2, online: 1, warning: 1, offline: 0, attention: 1,
      total_hashrate_hs: 1100000000000, total_hashrate_str: '1.10 TH/s',
      total_power_w: 29.5, avg_temperature_c: 63.4, avg_health_score: 78, best_diff: '2.10G', efficiency_jth: 26.8,
    },
    device_health: [
      {
        id: 'e2e-axe-1', name: 'E2E Bitaxe Alfa', model: 'Gamma', manufacturer: 'Bitaxe', firmware: 'AxeOS', firmware_version: '2.4.0',
        status: 'ONLINE', health_score: 96, issues: [], capabilities: [], agent_managed: true, latency_ms: 18, advice: [],
        telemetry: { hashrate_hs: 600000000000, hashrate_str: '600 GH/s', temperature: 58, power_watts: 14.5, efficiency_jth: 24.17,
          shares_accepted: 4321, fan_rpm: 0, pool_url: 'stratum+tcp://e2e@pool.e2e.test:3333', uptime_str: '3d 2h', ts: t - 10 },
      },
      {
        id: 'e2e-axe-2', name: 'E2E Bitaxe Bravo', model: 'Gamma', manufacturer: 'Bitaxe', status: 'WARNING', health_score: 61,
        issues: ['high_temperature'], capabilities: [], advice: [],
        telemetry: { hashrate_hs: 500000000000, temperature: 72, power_watts: 15, ts: t - 12 },
      },
    ],
    groups: { online: [], warning: [], offline: [] },
    agent: { alive: false, last_seen: null, scan: null },
  };
}

test.describe('desktop', { tag: '@desktop' }, () => {
  test('/v3/equipamentos/frota: estado do worker e da frota com valores da fixture', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/equipamentos/frota');
    await expect(page.getByRole('heading', { name: 'Workers / pool' })).toBeVisible();
    await expect(reading(page, 'Hashrate do worker')).toContainText('1,25 TH/s');
    await expect(reading(page, 'Hashrate da rede')).toContainText('800,0 EH/s');
    await expect(reading(page, 'Altura da rede').locator('.reading__number')).toHaveText(`900${N}000`);
    await expect(reading(page, 'Equipamentos locais online').locator('.reading__number')).toHaveText('2/2');
    await expect(reading(page, 'Workers da pool com hashrate').locator('.reading__number')).toHaveText('2/2');
    // Sem proximity no snapshot: nenhuma estimativa inventada.
    await expect(reading(page, 'Chance por share').locator('.reading__number')).toHaveText('—');
    await checkClean(page, writes);
  });

  test('/v3/equipamentos/frota sem conexão: nada inventado, motivo explícito', async ({ page, net }) => {
    net.mode = 'error';
    await page.goto('/v3/equipamentos/frota');
    await expect(page.getByText('Sem conexão com o servidor: nenhum snapshot recebido.')).toBeVisible();
    await expect(reading(page, 'Hashrate do worker').locator('.reading__number')).toHaveText('—');
    await expect(page.getByText('Ainda no painel atual')).toHaveCount(0);
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('/v3/equipamentos/raio-x: um cartão por worker da pool', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/equipamentos/raio-x');
    const cards = page.getByRole('list', { name: 'Workers informados pela pool' }).getByRole('listitem');
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText('e2e-test-worker');
    await expect(cards.first()).toContainText('1,25 TH/s');
    await expect(cards.first()).toContainText('4.50 G');
    await expect(cards.nth(1)).toContainText('980,0 GH/s');
    await expect(cards.nth(1)).toContainText('sem share recente');
    await expect(page.locator('.equip__summary')).toContainText('2 workers · 2 com hashrate · 2,23 TH/s');
    await checkClean(page, writes);
  });

  test('/v3/equipamentos/raio-x snapshot velho: desatualizado, nunca ao vivo', async ({ page, net }) => {
    net.mode = 'stale';
    await page.goto('/v3/equipamentos/raio-x');
    await expect(page.locator('.equip__fresh')).toHaveText('desatualizado · há 15 min');
  });

  test('/v3/equipamentos/dispositivos: frota vazia do stub = DESCONHECIDO, nada inventado', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/equipamentos/dispositivos');
    await expect(page.locator('.equip__badge').first()).toHaveText('DESCONHECIDO');
    await expect(page.locator('[data-key="online"] dd')).toHaveText('—');
    await expect(page.getByText(/estado desconhecido, nenhum valor presumido/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/#axe-fleet-panel');
    await checkClean(page, writes);
  });

  test('/v3/equipamentos/dispositivos: equipamentos agrupados com os valores da frota', async ({ page }) => {
    const writes = trackWrites(page);
    // Registrada depois do guarda de net.js: a rota mais recente tem prioridade.
    await page.route('**/api/axe-fleet/health', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fleetBody()) }),
    );
    await page.goto('/v3/equipamentos/dispositivos');
    await expect(page.locator('.equip__badge').first()).toHaveText('1 EM ATENÇÃO');
    await expect(page.locator('[data-key="hr"] dd')).toHaveText('1,10 TH/s');
    await expect(page.locator('[data-key="online"] dd')).toHaveText('1');
    const alfa = page.locator('[data-device="e2e-axe-1"]');
    await expect(alfa).toContainText('600,0 GH/s');
    await expect(alfa).toContainText('96/100');
    await expect(alfa).toContainText('pool.e2e.test');
    await expect(alfa).toContainText('0 RPM');
    await expect(alfa).toContainText('via agente local');
    await expect(page.locator('[data-device="e2e-axe-2"]')).toContainText('temperatura alta');
    await expect(page.getByRole('heading', { name: '1 ATENÇÃO' })).toBeVisible();
    await checkClean(page, writes);
  });

  test('/v3/equipamentos/agente-local: status do Tailscale e checklist', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/equipamentos/agente-local');
    await expect(page.locator('.equip__badge').first()).toHaveText('CONECTADO');
    await expect(page.getByText('100.64.0.7')).toBeVisible();
    await expect(page.getByText('tail-e2e.ts.net')).toBeVisible();
    await expect(page.getByText('3/5')).toBeVisible();
    await expect(page.locator('.equip__steps li')).toHaveCount(5);
    await expect(page.getByText('Monitorar a frota (e2e)')).toBeVisible();
    await checkClean(page, writes);
  });

  test('/v3/equipamentos/agente-local 401: SEM AUTORIZAÇÃO com link para entrar', async ({ page, net }) => {
    net.override['/api/tailscale'] = () => ({ status: 401, body: { error: 'authentication required' } });
    net.override['/api/axe-fleet/remote/onboarding'] = () => ({ status: 403, body: { error: 'forbidden' } });
    await page.goto('/v3/equipamentos/agente-local');
    await expect(page.getByText(/Status do Tailscale: SEM AUTORIZAÇÃO/)).toBeVisible();
    await expect(page.getByText(/Checklist: SEM AUTORIZAÇÃO/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Entrar no painel' }).first()).toHaveAttribute('href', '/');
    expect(await seriousAxeViolations(page)).toEqual([]);
  });

  test('/v3/equipamentos/reportado-vs-pool: reportado sim, desvio nunca calculado', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/equipamentos/reportado-vs-pool');
    await expect(reading(page, 'Worker (reportado)')).toContainText('1,25 TH/s');
    await expect(reading(page, 'Pool (observado)').locator('.reading__number')).toHaveText('—');
    await expect(reading(page, 'Desvio').locator('.reading__number')).toHaveText('—');
    await expect(page.locator('.equip__badge')).toHaveText('NÃO COMPARÁVEL');
    await checkClean(page, writes);
  });

  test('/v3/equipamentos/energy-advisor: evidência medida; cenários no painel atual', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/equipamentos/energy-advisor');
    await expect(page.locator('[data-key="power"] dd')).toHaveText('14,6 W');
    await expect(page.locator('[data-key="hashrate"] dd')).toHaveText('1,100 TH/s');
    await expect(page.locator('[data-key="age"] dd')).toHaveText(/^há [2-3] min$/);
    await expect(page.locator('.equip__badge').first()).toHaveText('Evidência recente — cenário não é previsão');
    await expect(page.getByText('Não configurado')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Fazer isso no painel atual' })).toHaveAttribute('href', '/energy-advisor');
    await checkClean(page, writes);
  });

  test('/v3/equipamentos/energy-advisor 401: sem autorização, nenhum valor', async ({ page, net }) => {
    net.override['/api/energy-advisor/devices'] = () => ({ status: 401, body: { error: 'authentication required' } });
    await page.goto('/v3/equipamentos/energy-advisor');
    await expect(page.getByText(/Dispositivos: SEM AUTORIZAÇÃO/)).toBeVisible();
    await expect(page.locator('[data-key="power"]')).toHaveCount(0);
  });

  test('/v3/equipamentos/thermal-timeline: faixas sem interpolar, zero real e PWM separado', async ({ page }) => {
    const writes = trackWrites(page);
    await page.goto('/v3/equipamentos/thermal-timeline');
    await expect(page.locator('[data-key="coverage"]')).toContainText('4 observações · 1 lacunas de observação · 0 registros ignorados');
    await expect(page.locator('.equip__lane')).toHaveCount(4);
    await expect(page.locator('.equip__lane[data-key="temperature_c"]')).toContainText('59,5 °C → 62,25 °C');
    await expect(page.locator('.equip__lane[data-key="fan_rpm"]')).toContainText('0 RPM → 3.000 RPM');
    await expect(page.locator('.equip__gap').first()).toBeAttached();
    await expect(page.getByText('PWM observado')).toBeVisible();
    await expect(page.getByText('45 %')).toBeVisible();
    await expect(page.getByText('Nenhum marco comprovado disponível neste recorte.')).toBeVisible();
    // Lente: inspecionar a primeira observação (RPM medido zero, não ausente).
    const lens = page.locator('[aria-label="Valores da observação selecionada"]');
    await page.getByLabel(/Inspecionar uma observação/).fill('0');
    await expect(lens).toContainText('59,5 °C');
    await expect(lens).toContainText('0 RPM');
    await expect(page.locator('.equip__cursor')).toHaveCount(4);
    await page.getByRole('button', { name: 'Ver janela inteira' }).click();
    await expect(page.getByRole('button', { name: 'Focar recorte observado' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/janela inteira consultada \(6 h\)/)).toBeVisible();
    await page.getByLabel('Janela').selectOption('24');
    await expect(page.locator('[data-key="coverage"]')).toContainText('4 observações');
    await checkClean(page, writes);
  });
});

test.describe('mobile 375×812', { tag: '@mobile' }, () => {
  const SECTIONS = ['frota', 'raio-x', 'dispositivos', 'agente-local', 'reportado-vs-pool', 'energy-advisor', 'thermal-timeline'];
  test('nenhuma seção de Equipamentos rola na horizontal em 375 px', async ({ page }) => {
    await page.route('**/api/axe-fleet/health', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fleetBody()) }),
    );
    for (const id of SECTIONS) {
      await page.goto(`/v3/equipamentos/${id}`);
      await expect(page.locator('.equip')).toBeVisible();
      await expect(page.getByText('Carregando dados reais…')).toHaveCount(0);
      const widths = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
      expect(widths.doc, `${id}: documentElement.scrollWidth`).toBeLessThanOrEqual(375);
      expect(widths.body, `${id}: body.scrollWidth`).toBeLessThanOrEqual(375);
    }
    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});
