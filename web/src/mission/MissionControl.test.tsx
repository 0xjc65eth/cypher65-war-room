import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MissionControl } from './MissionControl';

const now = Date.now();
const nowSec = Math.floor(now / 1000);

function health(devices: unknown[], stats: Record<string, unknown> = {}) {
  return { fleet_stats: { total_devices: devices.length, ...stats }, device_health: devices };
}
const d = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id,
  model: 'Gamma 601',
  status: 'ONLINE',
  issues: [],
  telemetry: { ts: nowSec - 20, hashrate_hs: 1.15e12, temperature: 56.3, power_watts: 17.3, efficiency_jth: 15.01, efficiency_calc: true },
  ...over,
});

let routes: Record<string, unknown>;
let failing: Set<string>;

beforeEach(() => {
  failing = new Set();
  routes = {
    '/api/alerts': { alerts: [{ id: 1, ts: nowSec - 60, severity: 'CRIT', message: 'casa-2: temperatura do ASIC 80.1 °C acima de 75 °C' }] },
    'chart-data': { device_id: 'x', count: 3, series: { ts: [nowSec - 60, nowSec - 30, nowSec], hashrate_hs: [1.1e12, 1.2e12, 1.15e12], temperature: [55, 56, 57], power_watts: [17, null, 18] } },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const key = Object.keys(routes).find((k) => url.includes(k));
      if (!key || [...failing].some((f) => url.includes(f))) return new Response('x', { status: 500 });
      return new Response(JSON.stringify(routes[key]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderMC() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MissionControl nowMs={now} />
    </QueryClientProvider>,
  );
}

describe('MissionControl', () => {
  it('shows a labeled matrix, written states, and the most severe machine first', async () => {
    routes['/api/axe-fleet/health'] = health(
      [d('casa-1'), d('casa-2', { issues: ['high_temperature'] }), d('casa-3', { status: 'OFFLINE', telemetry: {} })],
      { total_hashrate_hs: 3.45e12, total_power_w: 52, efficiency_jth: 15.1, avg_temperature_c: 60.2 },
    );
    renderMC();
    expect(await screen.findByText('SINAL ADQUIRIDO')).toBeInTheDocument();
    const matrix = screen.getByRole('region', { name: 'Matriz da frota' });
    expect(within(matrix).getByRole('button', { name: 'casa-2: ATENÇÃO (temperatura alta)' })).toBeInTheDocument();
    // Never reported -> SEM DADOS, not OFFLINE.
    expect(within(matrix).getByRole('button', { name: 'casa-3: SEM DADOS' })).toBeInTheDocument();
    const rows = within(screen.getByRole('region', { name: 'Canais' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('casa-2');
    expect(screen.getByText('3,45')).toBeInTheDocument();
    expect(screen.getByText('J/TH · calc')).toBeInTheDocument();
    // The never-reported machine shows dashes and "nunca", not zeros.
    expect(rows[2]).toHaveTextContent('casa-3');
    expect(rows[2]).toHaveTextContent('nunca');
    expect(rows[2]).not.toHaveTextContent(/\b0\.0\b/);
  });

  it('the matrix is one tab stop and the arrow keys move between machines', async () => {
    routes['/api/axe-fleet/health'] = health([d('casa-1'), d('casa-2'), d('casa-3')]);
    renderMC();
    const matrix = await screen.findByRole('group', { name: /use as setas/ });
    const cells = within(matrix).getAllByRole('button');
    expect(cells.filter((c) => c.tabIndex === 0)).toHaveLength(1);
    const start = cells.find((c) => c.tabIndex === 0)!;
    start.focus();
    fireEvent.keyDown(start, { key: 'End' });
    expect(document.activeElement).toBe(cells[cells.length - 1]);
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toBe(cells[0]);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cells[1]);
  });

  it('opens traces for the selected machine and lists events', async () => {
    routes['/api/axe-fleet/health'] = health([d('casa-1'), d('casa-2')]);
    renderMC();
    await screen.findByText('SINAL ADQUIRIDO');
    fireEvent.click(screen.getByRole('button', { name: 'casa-2: NOMINAL' }));
    const detail = await screen.findByRole('region', { name: 'Máquina casa-2' });
    expect(await within(detail).findByRole('img', { name: /Hashrate: 3 pontos/ })).toBeInTheDocument();
    // Power has a null sample: 2 measured points, nothing filled in.
    expect(within(detail).getByRole('img', { name: /Potência: 2 pontos/ })).toBeInTheDocument();
    const log = screen.getByRole('region', { name: 'Registro de eventos' });
    expect(await within(log).findByText('CRIT')).toBeInTheDocument();
  });

  it('selects by default the most severe machine that has history, not a never-reported one', async () => {
    routes['/api/axe-fleet/health'] = health([
      d('ok-1'),
      d('nunca', { status: 'OFFLINE', telemetry: { uptime_str: '—' } }),
      d('quente', { issues: ['high_temperature'] }),
    ]);
    renderMC();
    expect(await screen.findByRole('region', { name: 'Máquina quente' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'nunca: SEM DADOS' }));
    const detail = await screen.findByRole('region', { name: 'Máquina nunca' });
    expect(detail).not.toHaveTextContent('ligada há');
  });

  it('missing fleet values render as "sem valor", never 0', async () => {
    routes['/api/axe-fleet/health'] = health([d('a')], { total_power_w: null, efficiency_jth: null });
    renderMC();
    await screen.findByText('SINAL ADQUIRIDO');
    const strip = screen.getByRole('region', { name: 'Frota' });
    expect(within(strip).getAllByText('sem valor').length).toBeGreaterThanOrEqual(2);
  });

  it('shows SINAL PERDIDO and no fake numbers when the first fetch fails', async () => {
    failing.add('/api/axe-fleet/health');
    renderMC();
    expect(await screen.findByText('SINAL PERDIDO', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('sem quadro recebido')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Frota' })).toBeNull();
  });

  it('large fleets: matrix without labels, table capped with a show-all toggle', async () => {
    routes['/api/axe-fleet/health'] = health(Array.from({ length: 60 }, (_, i) => d(`m-${String(i).padStart(3, '0')}`)));
    renderMC();
    await screen.findByText('SINAL ADQUIRIDO');
    const table = screen.getByRole('region', { name: 'Canais' });
    expect(within(table).getAllByRole('row')).toHaveLength(26);
    fireEvent.click(within(table).getByRole('button', { name: 'mostrar todas (60)' }));
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(61));
  });

  it('expired session says so instead of SINAL PERDIDO', async () => {
    routes['/api/axe-fleet/health'] = { error: 'unauthorized' };
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url).includes('/api/axe-fleet/health')
        ? new Response('{}', { status: 401 })
        : new Response(JSON.stringify({ alerts: [] }), { status: 200 }),
    );
    renderMC();
    expect(await screen.findByText(/Sessão expirada ou ausente/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('SEM AUTORIZAÇÃO')).toBeInTheDocument();
    expect(screen.queryByText('SINAL PERDIDO')).toBeNull();
  });

  it('hashrate trace picks its unit from the data (kH/s miner never shows 0.00 TH/s)', async () => {
    routes['/api/axe-fleet/health'] = health([d('nerdminer', { telemetry: { ts: nowSec - 5, hashrate_hs: 52000 } })]);
    routes['chart-data'] = { device_id: 'nerdminer', count: 2, series: { ts: [nowSec - 30, nowSec], hashrate_hs: [51000, 52000] } };
    renderMC();
    const detail = await screen.findByRole('region', { name: 'Máquina nerdminer' });
    expect(await within(detail).findByRole('img', { name: /Hashrate: 2 pontos.*último 52,00 kH\/s/ })).toBeInTheDocument();
    expect(detail).not.toHaveTextContent('0.00 TH/s');
  });

  it('empty account explains how to add machines', async () => {
    routes['/api/axe-fleet/health'] = health([]);
    renderMC();
    expect(await screen.findByText(/Nenhuma máquina nesta conta/)).toBeInTheDocument();
  });
});
