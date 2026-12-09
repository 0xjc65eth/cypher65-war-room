// Arquivo separado: o vi.mock de ModuleNav vale para o arquivo inteiro.
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { useSnapshot } from '../api/useSnapshot';

vi.mock('../api/useSnapshot', () => ({ POLL_MS: 15000, useSnapshot: vi.fn() }));
vi.mock('../api/fleet', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/fleet')>();
  const idle = { data: undefined, isError: false, error: null, dataUpdatedAt: 0 };
  return { ...real, useFleetHealth: vi.fn(() => idle), useActiveAlerts: vi.fn(() => idle) };
});
vi.mock('../alerts/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../alerts/api')>();
  const idle = { data: undefined, isError: false, error: null, dataUpdatedAt: 0 };
  return { ...real, useAlertList: vi.fn(() => idle) };
});
const navRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock('./ModuleNav', () => ({
  ModuleNav: () => {
    navRenders.count += 1;
    return <nav aria-label="Módulos" />;
  },
}));

const T0 = 1_800_000_000_000;

describe('Shell clock', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(useSnapshot).mockReset();
  });

  it('1 s ticks advance the top bar age without re-rendering a child that ignores the clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const result = {
      data: {
        ts: T0 / 1000 - 50,
        worker: { hashrate: 1e12, lastSubmission: T0 / 1000 - 30 },
        network: { height: null, difficulty: null, hashrate: null, stale: false },
        btc_price: { usd: null, stale: false },
      },
      lastOkAtMs: T0,
    };
    vi.mocked(useSnapshot).mockReturnValue(result);
    render(
      <MemoryRouter basename="/v3" initialEntries={['/v3/painel/estado']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const bar = screen.getByRole('banner');
    expect(within(bar).getByText(/há 50 s/)).toBeInTheDocument();
    const before = navRenders.count;
    act(() => vi.advanceTimersByTime(1000));
    act(() => vi.advanceTimersByTime(1000));
    act(() => vi.advanceTimersByTime(1000));
    expect(within(bar).getByText(/há 53 s/)).toBeInTheDocument();
    expect(navRenders.count).toBe(before);
  });
});
