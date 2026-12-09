// Arquivo separado: o vi.mock parcial de ./derive vale para o arquivo inteiro.
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../App';
import { useSnapshot } from '../../api/useSnapshot';
import { derivePainel } from './derive';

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
vi.mock('./derive', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./derive')>();
  return { ...actual, derivePainel: vi.fn(actual.derivePainel) };
});

const T0 = 1_800_000_000_000;

describe('PainelConsole re-render', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(useSnapshot).mockReset();
  });

  it('the 1 s clock re-renders only age readers, not PainelConsole (derivePainel runs once per render)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    const s = T0 / 1000;
    vi.mocked(useSnapshot).mockReturnValue({
      data: {
        ts: s - 5,
        worker: { name: 'rig-a', hashrate: 1e12, lastSubmission: s - 30 },
        all_workers: [{ name: 'rig-a', hashrate: 1e12, lastSubmission: s - 30 }],
        network: { height: 900000, difficulty: null, hashrate: null, stale: false },
        btc_price: { usd: 95000, stale: false },
      },
      lastOkAtMs: T0,
    });
    render(
      <MemoryRouter basename="/v3" initialEntries={['/v3/painel/console']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const calls = vi.mocked(derivePainel).mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000));
    expect(screen.getAllByText('há 33 s').length).toBeGreaterThan(0);
    expect(vi.mocked(derivePainel).mock.calls.length).toBe(calls);
  });
});
