import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { useSnapshot, type UseSnapshotResult } from '../api/useSnapshot';
import { ApiError } from '../api/client';
import type { Snapshot } from '../api/types';
import type { Module } from '../nav/registry';
import { PendingSection } from './PendingSection';

vi.mock('../api/useSnapshot', () => ({ POLL_MS: 15000, useSnapshot: vi.fn() }));
vi.mock('../api/fleet', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/fleet')>();
  const idle = { data: undefined, isError: false, error: null, dataUpdatedAt: 0 };
  return { ...real, useFleetHealth: vi.fn(() => idle), useActiveAlerts: vi.fn(() => idle) };
});

const nowSec = () => Math.floor(Date.now() / 1000);

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    ts: nowSec() - 5,
    worker: { hashrate: 1.2e12, lastSubmission: nowSec() - 30 },
    pool: null,
    network: { height: 900000, difficulty: null, hashrate: null, stale: false },
    btc_price: { usd: 100000, stale: false },
    all_workers: [{ name: 'a' }, { name: 'b' }],
    axe_fleet: [
      { device_id: 'd1', status: 'ONLINE', temperature: 61.5, ts: nowSec() - 10 },
      { device_id: 'd2', status: 'ONLINE', temperature: 72, ts: nowSec() - 12 },
    ],
    ...over,
  };
}

function mockSnapshot(result: UseSnapshotResult) {
  vi.mocked(useSnapshot).mockReturnValue(result);
}

function renderAt(path: string) {
  // /v3/alertas renderiza AlertsView (react-query): provider próprio, sem novas tentativas.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter basename="/v3" initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Shell', () => {
  beforeEach(() => {
    mockSnapshot({ data: snap(), lastOkAtMs: Date.now() });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ alerts: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.mocked(useSnapshot).mockReset();
  });

  it('says "sem login" when the server answers with the anonymous tenant', () => {
    mockSnapshot({ data: snap({ worker: undefined, tenant_scope: 'anonymous' }), lastOkAtMs: Date.now() });
    renderAt('/v3/painel');
    expect(screen.getByRole('contentinfo', { name: 'Fontes de dados' })).toHaveTextContent('sem login · entre no painel');
  });

  it('shows the module title and marks the active tab on /v3/alertas', () => {
    renderAt('/v3/alertas');
    expect(screen.getByRole('heading', { level: 1, name: 'Alertas' })).toBeInTheDocument();
    const tablist = screen.getByRole('tablist');
    const active = within(tablist).getByRole('tab', { selected: true });
    expect(active).toHaveAttribute('aria-selected', 'true');
    expect(active).toHaveTextContent('Alertas');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', active.id);
  });

  it('marks the active module in the nav with aria-current', () => {
    renderAt('/v3/alertas');
    const nav = screen.getByRole('navigation', { name: 'Módulos' });
    expect(within(nav).getByRole('link', { name: 'Alertas' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Painel' })).not.toHaveAttribute('aria-current');
  });

  it('shows a link to the legacy panel for an unmigrated section', () => {
    renderAt('/v3/eventos/terminal');
    expect(screen.getByText('Ainda no painel atual')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /abrir no painel atual/i });
    expect(link).toHaveAttribute('href', '/#terminal-panel');
  });

  it('renders the real alerts view on /v3/alertas', async () => {
    renderAt('/v3/alertas');
    expect(screen.getByRole('group', { name: 'Filtros de alertas' })).toBeInTheDocument();
    expect(await screen.findByText('Nenhum alerta ativo nesta conta.')).toBeInTheDocument();
  });

  it('links separate legacy pages by their route', () => {
    // Seção sintética: não depende de uma página separada real ainda pendente.
    const module = { id: 'm', label: 'Módulo', group: 'operacao', sections: [] } as unknown as Module;
    render(<PendingSection module={module} section={{ id: 'x', label: 'X', legacyAnchor: '/pagina-x' }} />);
    expect(screen.getByRole('link', { name: /abrir no painel atual/i })).toHaveAttribute('href', '/pagina-x');
    expect(screen.getByText(/é uma página separada/)).toBeInTheDocument();
  });

  it('shows age and stale state in the top bar for an 840 s old snapshot', () => {
    mockSnapshot({ data: snap({ ts: nowSec() - 840 }), lastOkAtMs: Date.now() });
    renderAt('/v3/alertas');
    const bar = screen.getByRole('banner');
    expect(within(bar).getByText(/há 14 min/)).toBeInTheDocument();
    expect(within(bar).getByText(/desatualizado/)).toBeInTheDocument();
    expect(screen.getByText('Dados desatualizados')).toBeInTheDocument();
  });

  it('keeps the last hashrate visible and says "sem conexão" after a failed poll', () => {
    mockSnapshot({ data: snap(), error: new ApiError(503), lastOkAtMs: Date.now() - 120_000 });
    renderAt('/v3/painel');
    const bar = screen.getByRole('banner');
    expect(within(bar).getByText(/sem conexão/)).toBeInTheDocument();
    expect(within(bar).getByText(/há 2 min/)).toBeInTheDocument();
    const strip = screen.getByRole('region', { name: 'Estado da operação' });
    expect(within(strip).getByText('1,20')).toBeInTheDocument();
    expect(within(strip).getByText('TH/s')).toBeInTheDocument();
  });

  it('verdict says "Sem conexão" after success then error with a fresh ts, last values kept', () => {
    mockSnapshot({ data: snap({ ts: nowSec() - 5 }), error: new ApiError(500), lastOkAtMs: Date.now() - 5_000 });
    renderAt('/v3/painel');
    const strip = screen.getByRole('region', { name: 'Estado da operação' });
    expect(within(strip).getByText('Sem conexão')).toBeInTheDocument();
    expect(within(strip).queryByText('Minerando')).toBeNull();
    expect(within(strip).getByText('1,20')).toBeInTheDocument();
    expect(within(strip).getByText('TH/s')).toBeInTheDocument();
    expect(within(strip).getByText('há 30 s')).toBeInTheDocument();
    expect(within(strip).queryByText('ao vivo')).toBeNull();
    expect(within(strip).getAllByText('última leitura').length).toBe(4);
  });

  it('worker fallback (_stale): hashrate, workers and last share never say "ao vivo"', () => {
    mockSnapshot({
      data: snap({
        worker: { hashrate: 1.2e12, lastSubmission: nowSec() - 30, _stale: true },
        axe_fleet: [{ device_id: 'd1', status: 'ONLINE', temperature: 61.5, ts: nowSec() - 10 }],
      }),
      lastOkAtMs: Date.now(),
    });
    renderAt('/v3/painel');
    const strip = screen.getByRole('region', { name: 'Estado da operação' });
    expect(within(strip).getByText('Dados desatualizados')).toBeInTheDocument();
    expect(within(strip).getAllByText('desatualizado')).toHaveLength(3);
    // a temperatura vem de outra fonte (o push do equipamento), que está em dia
    expect(within(strip).getAllByText('ao vivo')).toHaveLength(1);
    expect(within(strip).getByText('61,5')).toBeInTheDocument();
  });

  it('a device that stopped pushing days ago never shows as the live max temperature', () => {
    mockSnapshot({
      data: snap({ axe_fleet: [{ device_id: 'old', status: 'ONLINE', temperature: 95, ts: nowSec() - 3 * 86400 }] }),
      lastOkAtMs: Date.now(),
    });
    renderAt('/v3/painel');
    const strip = screen.getByRole('region', { name: 'Estado da operação' });
    expect(within(strip).queryByText('95,0')).toBeNull();
    // Temperatura sem valor; a outra é o hashrate das máquinas, sem frota carregada.
    expect(within(strip).getAllByText('sem valor')).toHaveLength(2);
  });

  it('fills the status strip from the snapshot', () => {
    renderAt('/v3/painel');
    const strip = screen.getByRole('region', { name: 'Estado da operação' });
    expect(within(strip).getByText('Minerando')).toBeInTheDocument();
    expect(within(strip).getByText('2')).toBeInTheDocument();
    expect(within(strip).getByText('72,0')).toBeInTheDocument();
    expect(within(strip).getByText('há 30 s')).toBeInTheDocument();
    expect(within(strip).getByText('Workers')).toBeInTheDocument();
    expect(within(strip).queryByText('Workers ativos')).toBeNull();
    // temperatura carrega a idade do próprio equipamento (12 s), não a do snapshot (5 s)
    expect(within(strip).getByText('há 12 s')).toBeInTheDocument();
  });

  it('never invents values when the snapshot lacks them', () => {
    mockSnapshot({
      data: snap({ worker: undefined, all_workers: undefined, axe_fleet: [{ device_id: 'd', status: 'ONLINE', temperature: 900, ts: nowSec() - 5 }] }),
      lastOkAtMs: Date.now(),
    });
    renderAt('/v3/painel');
    const strip = screen.getByRole('region', { name: 'Estado da operação' });
    expect(within(strip).getByText('Sem worker na pool')).toBeInTheDocument();
    expect(within(strip).getAllByText('—')).toHaveLength(5);
    expect(within(strip).queryByText('ao vivo')).toBeNull();
    expect(within(strip).getAllByText('sem valor')).toHaveLength(5);
  });

  it('says "Aguardando dados" before the first snapshot', () => {
    mockSnapshot({ lastOkAtMs: null });
    renderAt('/v3/painel');
    expect(screen.getByText('Aguardando dados')).toBeInTheDocument();
  });

  it('lists the four groups in pt-BR', () => {
    renderAt('/v3/painel');
    const nav = screen.getByRole('navigation', { name: 'Módulos' });
    for (const g of ['Operação', 'Análise e mercado', 'Gestão', 'Referência']) {
      expect(within(nav).getByText(g)).toBeInTheDocument();
    }
  });

  it('redirects /v3 to the Painel module', () => {
    renderAt('/v3');
    expect(screen.getByRole('heading', { level: 1, name: 'Painel' })).toBeInTheDocument();
  });

  it('shows "Seção não encontrada" for an unknown module', () => {
    renderAt('/v3/nao-existe');
    expect(screen.getByRole('heading', { name: 'Seção não encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /voltar ao painel/i })).toHaveAttribute('href', '/v3/painel');
  });

  it('moves between tabs with the arrow keys', () => {
    renderAt('/v3/alertas');
    const first = screen.getByRole('tab', { selected: true });
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const second = screen.getByRole('tab', { selected: true });
    expect(second).toHaveTextContent('Eventos / shares');
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Alertas');
  });

  it('advances ages every second without a new poll', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    mockSnapshot({ data: snap({ ts: 1_800_000_000 - 50 }), lastOkAtMs: Date.now() });
    renderAt('/v3/painel');
    const bar = screen.getByRole('banner');
    expect(within(bar).getByText(/há 50 s/)).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(15_000));
    expect(within(bar).getByText(/há 1 min/)).toBeInTheDocument();
  });
});
