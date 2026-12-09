import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POLL_MS, useSnapshot } from './useSnapshot';
import type { Snapshot } from './types';

const snap = (ts: number): Snapshot => ({
  ts,
  worker: null,
  pool: null,
  network: { height: 900000, difficulty: null, hashrate: null, stale: false },
  btc_price: { usd: 100000, stale: false },
});

function wrapper() {
  const client = new QueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

describe('useSnapshot', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('accepts a tenant-scoped snapshot without worker', async () => {
    const scoped: Snapshot = {
      ts: 222,
      pool: null,
      network: { height: 1, difficulty: null, hashrate: null, stale: false },
      btc_price: { usd: null, stale: false },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => scoped }));
    const { result } = renderHook(() => useSnapshot(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data).toEqual(scoped));
    expect(result.current.data?.worker).toBeUndefined();
  });

  it('polls every 15s', () => {
    expect(POLL_MS).toBe(15000);
  });

  it('keeps the last good data and exposes the error after a failed poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => snap(111) })
      .mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useSnapshot(), { wrapper: wrapper() });
    expect(result.current.lastOkAtMs).toBeNull();
    await waitFor(() => expect(result.current.data?.ts).toBe(111));
    expect(result.current.error).toBeUndefined();
    const okAt = result.current.lastOkAtMs;
    expect(okAt).not.toBeNull();

    await vi.advanceTimersByTimeAsync(POLL_MS + 10);
    await waitFor(() => expect(result.current.error).toBeDefined());
    expect(result.current.data?.ts).toBe(111);
    expect(result.current.lastOkAtMs).toBe(okAt);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
