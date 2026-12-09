import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../App';
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { useSnapshot, type UseSnapshotResult } from '../../api/useSnapshot';

vi.mock('../../api/useSnapshot', () => ({ POLL_MS: 15000, useSnapshot: vi.fn() }));
vi.mock('../../api/fleet', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/fleet')>();
  const idle = { data: undefined, isError: false, error: null, dataUpdatedAt: 0 };
  return { ...real, useFleetHealth: vi.fn(() => idle), useActiveAlerts: vi.fn(() => idle) };
});
vi.mock('../../alerts/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../alerts/api')>();
  const idle = { data: undefined, isError: false, error: null, dataUpdatedAt: 0 };
  return { ...real, useAlertList: vi.fn(() => idle) };
});

const T0 = 1_800_000_000_000;
const NOW_S = T0 / 1000;

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    ts: NOW_S - 5,
    worker: { name: 'rig-a', hashrate: 1.2e12, bestDifficulty: 4.5e9, lastSubmission: NOW_S - 30 },
    pool: { stale: false },
    all_workers: [
      { id: 'a', name: 'rig-a', hashrate: 1.2e12, lastSubmission: NOW_S - 30 },
      { id: 'b', name: 'rig-b', hashrate: 9.8e11, lastSubmission: NOW_S - 400 },
    ],
    network: { height: 900000, difficulty: 1.2e14, hashrate: null, stale: false },
    btc_price: { usd: 95000, stale: false },
    ...over,
  };
}

function mock(result: UseSnapshotResult) {
  vi.mocked(useSnapshot).mockReturnValue(result);
}

function renderAt(path = '/v3/painel/console') {
  return render(
    <MemoryRouter basename="/v3" initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const quotes = () => screen.getByRole('region', { name: 'Cotações' });
const kpis = () => screen.getByRole('region', { name: 'Worker' });
const table = () => screen.getByRole('table', { name: /Workers da pool|Worker selecionado/ });
const bodyRows = () => within(table()).getAllByRole('row').slice(1);
const numberOf = (el: HTMLElement) => el.querySelector('.reading__number')?.textContent;
const readingOf = (region: HTMLElement, label: string) => {
  const el = within(region).getByText(label, { selector: '.reading__label' }).closest('.reading');
  if (!(el instanceof HTMLElement)) throw new Error(`reading ${label} not found`);
  return el;
};

describe('PainelConsole', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    mock({ data: snap(), lastOkAtMs: T0 });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(useSnapshot).mockReset();
  });

  it('renders quotes, worker KPIs and the pool worker table from the snapshot (happy path)', () => {
    renderAt();
    expect(screen.queryByText('Ainda no painel atual')).toBeNull();
    const btc = readingOf(quotes(), 'Preço BTC / USD');
    expect(numberOf(btc)).toBe('95\u202f000');
    expect(btc).toHaveTextContent('USD');
    expect(within(btc).getByText('ao vivo')).toBeInTheDocument();
    expect(within(btc).getByText('há 5 s')).toBeInTheDocument();
    expect(numberOf(readingOf(quotes(), 'Altura da rede'))).toBe('900\u202f000');
    expect(readingOf(quotes(), 'Dificuldade da rede')).toHaveTextContent('120 T');

    expect(readingOf(kpis(), 'Hashrate do worker')).toHaveTextContent('1,20 TH/s');
    expect(readingOf(kpis(), 'Melhor share')).toHaveTextContent('4.50 G');
    expect(readingOf(kpis(), 'Workers observados')).toHaveTextContent('2');
    expect(readingOf(kpis(), 'Última share')).toHaveTextContent('há 30 s');

    const rows = bodyRows();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('rig-a');
    expect(rows[0]).toHaveTextContent('1,20 TH/s');
    expect(rows[0]).toHaveTextContent('há 30 s');
    expect(rows[0]).toHaveTextContent('da pool · há 5 s');
    expect(rows[0]).not.toHaveTextContent('sem share recente');
    expect(rows[1]).toHaveTextContent('rig-b');
    // a linha nunca diz "ao vivo": o snapshot fresco não prova que o worker minera
    for (const row of rows) {
      expect(row).not.toHaveTextContent('ao vivo');
      expect(row.querySelector('.wtable__state--live')).toBeNull();
    }
    // última share de 6 min (> 150 s): âmbar, com texto
    const share = rows[1].querySelectorAll('td')[1];
    expect(share).toHaveTextContent('há 6 min');
    expect(share).toHaveTextContent('sem share recente');
    expect(share).toHaveClass('wtable__share--old');
  });

  it('pool.stale marks worker KPIs and rows stale even with a fresh snapshot ts', () => {
    mock({ data: snap({ pool: { stale: true } }), lastOkAtMs: T0 });
    renderAt();
    expect(within(kpis()).queryByText('ao vivo')).toBeNull();
    expect(within(kpis()).getAllByText('desatualizado')).toHaveLength(4);
    for (const row of bodyRows()) {
      expect(row).toHaveTextContent('desatualizado');
      expect(row).not.toHaveTextContent('ao vivo');
    }
    expect(within(readingOf(quotes(), 'Preço BTC / USD')).getByText('ao vivo')).toBeInTheDocument();
  });

  it('network.stale marks height and difficulty stale; the price keeps its own state', () => {
    mock({ data: snap({ network: { height: 900000, difficulty: 1.2e14, hashrate: null, stale: true } }), lastOkAtMs: T0 });
    renderAt();
    expect(within(readingOf(quotes(), 'Altura da rede')).getByText('desatualizado')).toBeInTheDocument();
    expect(within(readingOf(quotes(), 'Dificuldade da rede')).getByText('desatualizado')).toBeInTheDocument();
    expect(within(readingOf(quotes(), 'Preço BTC / USD')).getByText('ao vivo')).toBeInTheDocument();
  });

  it('connection error after success keeps the values as "última leitura" with their age', () => {
    mock({ data: snap(), error: new ApiError(503), lastOkAtMs: T0 - 60_000 });
    renderAt();
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).queryByText('ao vivo')).toBeNull();
    expect(readingOf(kpis(), 'Hashrate do worker')).toHaveTextContent('1,20 TH/s');
    expect(within(readingOf(kpis(), 'Hashrate do worker')).getByText('última leitura')).toBeInTheDocument();
    expect(within(readingOf(quotes(), 'Preço BTC / USD')).getByText('há 5 s')).toBeInTheDocument();
    for (const row of bodyRows()) expect(row).toHaveTextContent('última leitura');
  });

  it('named tenant without workers: an honest text line, dashes, no table and no invented 0', () => {
    mock({ data: snap({ worker: undefined, all_workers: undefined, tenant_scope: 't1' }), lastOkAtMs: T0 });
    renderAt();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(/Nenhum worker para mostrar/)).toHaveTextContent(/escopo desta conta/);
    expect(within(kpis()).getAllByText('—')).toHaveLength(4);
    expect(within(kpis()).queryByText('0')).toBeNull();
    expect(numberOf(readingOf(quotes(), 'Preço BTC / USD'))).toBe('95\u202f000');
  });

  it('before the first snapshot nothing is invented', () => {
    mock({ lastOkAtMs: null });
    renderAt();
    expect(within(screen.getByRole('tabpanel')).getAllByText('—')).toHaveLength(7);
    expect(screen.getByText(/Nenhum worker para mostrar/)).toHaveTextContent(/primeiro snapshot/);
    expect(screen.queryByRole('table')).toBeNull();
  });

  for (const [label, worker] of [
    ['healthy', { name: 'rig-a', hashrate: 1.2e12, lastSubmission: NOW_S - 30 }],
    ['fallback', { name: 'rig-a', hashrate: 1.2e12, lastSubmission: NOW_S - 30, _stale: true }],
  ] as const) {
    it(`empty all_workers with a selected worker (${label}): the row is labelled as the selected worker, never a pool count`, () => {
      mock({ data: snap({ worker: { ...worker }, all_workers: [] }), lastOkAtMs: T0 });
      renderAt();
      const caption = table().querySelector('caption');
      expect(caption).toHaveTextContent(/^Worker selecionado/);
      expect(caption).not.toHaveTextContent(/·\s*1/);
      expect(caption).toHaveTextContent(label === 'fallback' ? /reserva/ : /não listou workers/);
      expect(bodyRows()).toHaveLength(1);
      expect(readingOf(kpis(), 'Workers observados').querySelector('.reading__number')?.textContent).toBe('—');
    });
  }

  it('renders 200 rows', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ id: `w${i}`, name: `worker-${i}`, hashrate: (i + 1) * 1e9 }));
    mock({ data: snap({ all_workers: many }), lastOkAtMs: T0 });
    renderAt();
    expect(bodyRows()).toHaveLength(200);
  });

  it('sorts by column with buttons in the headers and exposes aria-sort', () => {
    renderAt();
    const header = (name: RegExp) => within(table()).getByRole('columnheader', { name });
    expect(header(/Hashrate/)).toHaveAttribute('aria-sort', 'descending');
    expect(header(/Worker/)).not.toHaveAttribute('aria-sort');
    fireEvent.click(within(header(/Worker/)).getByRole('button'));
    expect(header(/Worker/)).toHaveAttribute('aria-sort', 'ascending');
    expect(bodyRows().map((r) => r.querySelector('th')?.textContent)).toEqual(['rig-a', 'rig-b']);
    fireEvent.click(within(header(/Worker/)).getByRole('button'));
    expect(header(/Worker/)).toHaveAttribute('aria-sort', 'descending');
    expect(bodyRows().map((r) => r.querySelector('th')?.textContent)).toEqual(['rig-b', 'rig-a']);
    fireEvent.click(within(header(/Última share/)).getByRole('button'));
    expect(header(/Última share/)).toHaveAttribute('aria-sort', 'descending');
    expect(bodyRows()[0]).toHaveTextContent('rig-a');
  });

  it('is read-only: the only buttons are the sort headers, and there is no form', () => {
    const { container } = renderAt();
    const panel = screen.getByRole('tabpanel');
    const buttons = within(panel).getAllByRole('button');
    expect(buttons).toHaveLength(3);
    for (const b of buttons) expect(b.closest('th')).not.toBeNull();
    expect(container.querySelector('form')).toBeNull();
    expect(within(panel).getByRole('link', { name: /painel atual/i })).toHaveAttribute('href', '/#operation-console');
  });

  it('ages advance with the 1 s clock without a new poll', () => {
    renderAt();
    expect(readingOf(kpis(), 'Última share')).toHaveTextContent('há 30 s');
    for (let i = 0; i < 5; i++) act(() => vi.advanceTimersByTime(1000));
    expect(readingOf(kpis(), 'Última share')).toHaveTextContent('há 35 s');
    expect(bodyRows()[0]).toHaveTextContent('há 35 s');
  });

  it('/v3/painel/cotacoes shows only the quotes strip', () => {
    renderAt('/v3/painel/cotacoes');
    expect(numberOf(readingOf(quotes(), 'Preço BTC / USD'))).toBe('95\u202f000');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Worker' })).toBeNull();
  });

  it('/v3/painel/estado renders the migrated section (lazy chunk), not the pending notice', async () => {
    vi.useRealTimers();
    renderAt('/v3/painel/estado');
    expect(await screen.findByText('Evidência da operação')).toBeInTheDocument();
    expect(screen.queryByText('Ainda no painel atual')).toBeNull();
  });
});
