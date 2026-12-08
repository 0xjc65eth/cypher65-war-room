import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MissionControl, VIEW_KEY } from './MissionControl';
import { hasWebGL } from '../scene3d/webgl';

// jsdom não tem WebGL: a cena 3D é substituída por um dublê que expõe o que recebeu.
type SceneProps = {
  devices: { id: string }[];
  demo?: boolean;
  alerts?: { id: number }[];
  alertsUnavailable?: boolean;
  signal?: { lastKnown: boolean; frameAge: string };
};
const scene = vi.hoisted(() => ({ throws: false, last: null as null | SceneProps }));
vi.mock('../scene3d/FleetScene3D', () => ({
  default: (p: { devices: { id: string }[]; demo?: boolean; selectedId: string | null; onSelect: (id: string | null) => void }) => {
    if (scene.throws) throw new Error('falha simulada');
    scene.last = p;
    return (
      <div data-testid="fleet-3d" data-selected={p.selectedId ?? ''}>
        {p.devices.map((d) => (
          <button key={d.id} type="button" onClick={() => p.onSelect(d.id)}>
            cena {d.id}
          </button>
        ))}
      </div>
    );
  },
}));
vi.mock('../scene3d/webgl', () => ({ hasWebGL: vi.fn(() => true) }));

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
// Armazenamento em memória por teste (o localStorage do ambiente de teste não é confiável aqui).
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.mocked(hasWebGL).mockReturnValue(true);
  scene.throws = false;
  scene.last = null;
  window.history.replaceState(null, '', '/');
});
afterEach(() => vi.unstubAllGlobals());

function renderMC(nowMs = now) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MissionControl nowMs={nowMs} />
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

describe('MissionControl 2D | 3D', () => {
  const fleet3 = () => health([d('casa-1'), d('casa-2'), d('casa-3', { status: 'OFFLINE' })]);

  it('defaults to 2D: toggle pressed on 2D, matrix shown, 3D scene not mounted', async () => {
    routes['/api/axe-fleet/health'] = fleet3();
    renderMC();
    await screen.findByText('SINAL ADQUIRIDO');
    const toggle = screen.getByRole('group', { name: 'Visualização' });
    expect(within(toggle).getByRole('button', { name: '2D' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(toggle).getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('region', { name: 'Matriz da frota' })).toBeInTheDocument();
    expect(screen.queryByTestId('fleet-3d')).toBeNull();
  });

  it('3D lazy-loads the scene, persists the choice and keeps a keyboard list with the same labels', async () => {
    routes['/api/axe-fleet/health'] = fleet3();
    renderMC();
    await screen.findByText('SINAL ADQUIRIDO');
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    expect(await screen.findByTestId('fleet-3d')).toBeInTheDocument();
    expect(localStorage.getItem(VIEW_KEY)).toBe('3d');
    expect(screen.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('region', { name: 'Matriz da frota' })).toBeNull();
    const list = screen.getByRole('region', { name: 'Máquinas (3D)' });
    expect(within(list).getByRole('button', { name: 'casa-3: OFFLINE' })).toBeInTheDocument();
    // The channel table (full text alternative) stays in 3D.
    expect(screen.getByRole('region', { name: 'Canais' })).toBeInTheDocument();
    // Real devices only, never demo.
    expect(scene.last?.demo).toBeFalsy();
    expect(scene.last?.devices.map((x) => x.id).sort()).toEqual(['casa-1', 'casa-2', 'casa-3']);
  });

  it('a pick in 3D is the same selection in 2D', async () => {
    routes['/api/axe-fleet/health'] = fleet3();
    renderMC();
    await screen.findByText('SINAL ADQUIRIDO');
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    // The scene gets only the explicit pick (the default machine never moves the camera).
    expect(await screen.findByTestId('fleet-3d')).toHaveAttribute('data-selected', '');
    fireEvent.click(await screen.findByRole('button', { name: 'cena casa-2' }));
    expect(await screen.findByRole('region', { name: 'Máquina casa-2' })).toBeInTheDocument();
    expect(screen.getByTestId('fleet-3d')).toHaveAttribute('data-selected', 'casa-2');
    fireEvent.click(screen.getByRole('button', { name: '2D' }));
    const matrix = screen.getByRole('region', { name: 'Matriz da frota' });
    expect(within(matrix).getByRole('button', { name: 'casa-2: NOMINAL' })).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem(VIEW_KEY)).toBe('2d');
  });

  it('restores 3D from localStorage on load', async () => {
    localStorage.setItem(VIEW_KEY, '3d');
    routes['/api/axe-fleet/health'] = fleet3();
    renderMC();
    expect(await screen.findByTestId('fleet-3d')).toBeInTheDocument();
  });

  it('without WebGL stays on 2D with a written notice', async () => {
    localStorage.setItem(VIEW_KEY, '3d');
    vi.mocked(hasWebGL).mockReturnValue(false);
    routes['/api/axe-fleet/health'] = fleet3();
    renderMC();
    const notice = await screen.findByTestId('fleet-3d-fallback');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toHaveTextContent('WebGL indisponível');
    // The toggle tells the truth: 2D is what is on screen, and 3D cannot be chosen.
    expect(screen.getByRole('button', { name: '2D' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '3D' })).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Matriz da frota' })).toBeInTheDocument();
    expect(screen.queryByTestId('fleet-3d')).toBeNull();
  });

  it('a scene that crashes falls back to 2D instead of taking the page down', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    scene.throws = true;
    localStorage.setItem(VIEW_KEY, '3d');
    routes['/api/axe-fleet/health'] = fleet3();
    renderMC();
    expect(await screen.findByText(/Vista 3D falhou/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Matriz da frota' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Canais' })).toBeInTheDocument();
    quiet.mockRestore();
  });

  it('?demo=1 shows only fictitious machines with a persistent badge, never real data', async () => {
    window.history.replaceState(null, '', '/?demo=1');
    routes['/api/axe-fleet/health'] = fleet3();
    renderMC();
    expect(await screen.findByTestId('demo-badge')).toHaveTextContent('DEMONSTRAÇÃO — dados fictícios');
    await screen.findByTestId('fleet-3d');
    expect(scene.last?.demo).toBe(true);
    expect(scene.last?.devices.every((x) => x.id.startsWith('demo-'))).toBe(true);
    // Keyboard / screen-reader path for the fictitious machines too.
    const demoList = screen.getByRole('region', { name: 'Máquinas (demonstração)' });
    expect(within(demoList).getByRole('button', { name: /^demo-01: NOMINAL$/ })).toBeInTheDocument();
    fireEvent.click(within(demoList).getByRole('button', { name: /^demo-04: ATENÇÃO/ }));
    expect(screen.getByTestId('fleet-3d')).toHaveAttribute('data-selected', 'demo-04');
    // The real link status never sits above the fictitious scene.
    const header = screen.getByRole('banner', { name: 'Enlace de telemetria' });
    expect(header).toHaveTextContent('DEMONSTRAÇÃO');
    expect(header).not.toHaveTextContent('SINAL ADQUIRIDO');
    expect(header).not.toHaveTextContent('canais');
    expect(screen.queryByText(/casa-1/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Registro de eventos' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'sair da demonstração' }));
    expect(await screen.findByRole('region', { name: 'Matriz da frota' })).toBeInTheDocument();
    expect(screen.queryByTestId('demo-badge')).toBeNull();
  });

  it('a live frame reaches the scene as live; an old frame freezes it as "última leitura"', async () => {
    routes['/api/axe-fleet/health'] = fleet3();
    localStorage.setItem(VIEW_KEY, '3d');
    const live = renderMC();
    await screen.findByTestId('fleet-3d');
    await waitFor(() => expect(scene.last?.signal?.lastKnown).toBe(false));
    live.unmount();
    // Same frame seen 200 s later (> STALE_AFTER_SEC): the scene must not look live.
    renderMC(Date.now() + 200_000);
    await screen.findByTestId('fleet-3d');
    await waitFor(() => expect(scene.last?.signal?.lastKnown).toBe(true));
    expect(scene.last?.signal?.frameAge).toMatch(/^há /);
  });

  it('3D markers come from the 200-alert list, and hide when alerts fail', async () => {
    routes['/api/axe-fleet/health'] = fleet3();
    localStorage.setItem(VIEW_KEY, '3d');
    const first = renderMC();
    await screen.findByTestId('fleet-3d');
    await waitFor(() => expect(scene.last?.alerts?.length).toBe(1));
    expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/api/alerts?limit=200'))).toBe(true);
    expect(scene.last?.alertsUnavailable).toBe(false);
    first.unmount();
    failing.add('/api/alerts');
    renderMC();
    await screen.findByTestId('fleet-3d');
    await waitFor(() => expect(scene.last?.alertsUnavailable).toBe(true), { timeout: 4000 });
  });

  it('an empty account offers the demo explicitly', async () => {
    routes['/api/axe-fleet/health'] = health([]);
    renderMC();
    fireEvent.click(await screen.findByRole('button', { name: 'ver demonstração' }));
    expect(await screen.findByTestId('demo-badge')).toBeInTheDocument();
    expect(await screen.findByTestId('fleet-3d')).toBeInTheDocument();
  });
});
