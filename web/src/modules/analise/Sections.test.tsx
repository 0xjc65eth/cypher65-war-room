import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { useSnapshot } from '../../api/useSnapshot';
import { Cenarios, Diagnosticos, Ranking, Worker } from './Sections';

vi.mock('../../api/useSnapshot', () => ({ POLL_MS: 15000, useSnapshot: vi.fn() }));

const NOW = Math.floor(Date.now() / 1000);
const base = { ts: NOW - 5, network: { height: 900000, difficulty: 1e14, hashrate: 8e20, stale: false }, btc_price: { usd: 95000, stale: false } };

function mount(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Análise sections', () => {
  afterEach(() => vi.mocked(useSnapshot).mockReset());

  it('loading, auth and error each have their own text', () => {
    vi.mocked(useSnapshot).mockReturnValue({ lastOkAtMs: null });
    const { unmount } = mount(<Worker />);
    expect(screen.getByText('Carregando o snapshot…')).toBeTruthy();
    unmount();
    vi.mocked(useSnapshot).mockReturnValue({ error: new ApiError(401), lastOkAtMs: null });
    const second = mount(<Worker />);
    expect(screen.getByText(/SEM AUTORIZAÇÃO · entre no painel com sua conta/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Entrar no painel' }).getAttribute('href')).toBe('/');
    second.unmount();
    vi.mocked(useSnapshot).mockReturnValue({ error: new ApiError(500), lastOkAtMs: null });
    mount(<Worker />);
    expect(screen.getByRole('alert').textContent).toMatch(/Não foi possível ler o snapshot/);
  });

  it('keeps data on a failed refetch and labels it as the last reading', () => {
    vi.mocked(useSnapshot).mockReturnValue({ data: { ...base, worker: { hashrate: 1.25e12 } }, error: new ApiError(500), lastOkAtMs: 1 });
    mount(<Worker />);
    expect(screen.getByText('1,25')).toBeTruthy();
    expect(screen.getByText(/última leitura \(o último poll falhou\)/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Abrir no painel atual' }).getAttribute('href')).toBe('/#hero-worker');
  });

  it('named tenant: operator data is scoped out, with a legacy link', () => {
    vi.mocked(useSnapshot).mockReturnValue({ data: { ...base, tenant_scope: 't1' }, lastOkAtMs: 1 });
    mount(<Diagnosticos />);
    expect(screen.getByText(/não vem no snapshot desta conta/)).toBeTruthy();
  });

  it('diagnostic cards navigate inside v3 only', () => {
    vi.mocked(useSnapshot).mockReturnValue({
      data: { ...base, command_center: [{ id: 'a', severity: 'warn', title: 'T', message: 'M', action: 'VER FLEET', target: 'fleet', panel: 'axe-fleet-panel' }] },
      lastOkAtMs: 1,
    } as never);
    mount(<Diagnosticos />);
    expect(screen.getByRole('link', { name: 'VER FROTA →' }).getAttribute('href')).toBe('/equipamentos/telemetria');
  });

  it('cenários: mode switch is local; solo shows the model interval', () => {
    vi.mocked(useSnapshot).mockReturnValue({
      data: { ...base, profitability: { cost_mode: 'none', net_btc_per_day_pool: 0.00001, solo_expected_time_to_block_days: 10 } },
      lastOkAtMs: 1,
    } as never);
    mount(<Cenarios />);
    expect(screen.getByText('custo não configurado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Solo' }));
    expect(screen.getByRole('button', { name: 'Solo' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Intervalo médio · modelo')).toBeTruthy();
    expect(screen.getByText('10,0 dias')).toBeTruthy();
  });

  it('ranking: table with caption and row headers; load-more offered when total > rows', () => {
    vi.mocked(useSnapshot).mockReturnValue({
      data: { ...base, leaderboard_table_top_30: [{ address: 'e2e-a', diff_rank: 1 }], leaderboard_total: 40 },
      lastOkAtMs: 1,
    } as never);
    mount(<Ranking />);
    expect(screen.getByRole('table', { name: /Ranking da pool · 1 de 40 mineradores/ })).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: 'e2e-a' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Carregar mais 50' })).toBeTruthy();
  });
});
