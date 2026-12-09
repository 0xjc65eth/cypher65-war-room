import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiGet } from './client';
import { getAuthToken } from './session';

const KEY = '_cypher65_auth_session';
const NOW_MS = 1_800_000_000_000;
const NOW_S = NOW_MS / 1000;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

function mockFetch(res: Partial<Response> & { jsonBody?: unknown }) {
  const fn = vi.fn(async () => ({
    ok: res.ok ?? true,
    status: res.status ?? 200,
    json: async () => res.jsonBody ?? {},
  }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

function sentHeaders(fn: ReturnType<typeof mockFetch>): Headers {
  const init = (fn.mock.calls[0] as unknown as [string, RequestInit])[1];
  return new Headers(init.headers);
}

describe('api client', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.useFakeTimers();
    vi.setSystemTime(NOW_MS);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends Authorization only when a valid session exists', async () => {
    localStorage.setItem(KEY, JSON.stringify({ access_token: 'tok', expires_at: NOW_S + 3600 }));
    const fn = mockFetch({ jsonBody: { ok: 1 } });
    await expect(apiGet('/api/snapshot')).resolves.toEqual({ ok: 1 });
    expect(sentHeaders(fn).get('Authorization')).toBe('Bearer tok');
  });

  it('omits Authorization without a session', async () => {
    const fn = mockFetch({});
    await apiGet('/api/snapshot');
    expect(sentHeaders(fn).has('Authorization')).toBe(false);
  });

  it('omits Authorization when expired or inside the 30s margin', async () => {
    const fn1 = mockFetch({});
    localStorage.setItem(KEY, JSON.stringify({ access_token: 'tok', expires_at: NOW_S - 1 }));
    await apiGet('/x');
    expect(sentHeaders(fn1).has('Authorization')).toBe(false);

    localStorage.setItem(KEY, JSON.stringify({ access_token: 'tok', expires_at: NOW_S + 30 }));
    expect(getAuthToken(NOW_MS)).toBeNull();
    localStorage.setItem(KEY, JSON.stringify({ access_token: 'tok', expires_at: NOW_S + 31 }));
    expect(getAuthToken(NOW_MS)).toBe('tok');
  });

  it('rejects sessions missing token or expires_at, or malformed JSON', () => {
    localStorage.setItem(KEY, JSON.stringify({ expires_at: NOW_S + 3600 }));
    expect(getAuthToken(NOW_MS)).toBeNull();
    localStorage.setItem(KEY, JSON.stringify({ access_token: 'tok' }));
    expect(getAuthToken(NOW_MS)).toBeNull();
    localStorage.setItem(KEY, '{not json');
    expect(getAuthToken(NOW_MS)).toBeNull();
  });

  it('does not break when storage throws', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
    });
    const fn = mockFetch({ jsonBody: { ok: 1 } });
    await expect(apiGet('/api/snapshot')).resolves.toEqual({ ok: 1 });
    expect(sentHeaders(fn).has('Authorization')).toBe(false);
  });

  it('throws ApiError with status on non-2xx', async () => {
    mockFetch({ ok: false, status: 500 });
    const err = await apiGet('/api/snapshot').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(500);
  });

  it('renews an expired access token with the stored refresh token', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ access_token: 'old', refresh_token: 'r1', expires_at: NOW_S - 10, tenant_id: 't1' }),
    );
    const fn = vi.fn(async (url: string) =>
      url === '/api/auth/refresh'
        ? { ok: true, status: 200, json: async () => ({ access_token: 'new', expires_at: NOW_S + 3600 }) }
        : { ok: true, status: 200, json: async () => ({ ok: 1 }) },
    );
    vi.stubGlobal('fetch', fn);
    await expect(apiGet('/api/snapshot')).resolves.toEqual({ ok: 1 });
    const [, init] = fn.mock.calls[1] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer new');
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    expect(saved).toMatchObject({ access_token: 'new', refresh_token: 'r1', tenant_id: 't1' });
  });

  it('retries once after a 401 and then reports the error', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ access_token: 'tok', refresh_token: 'r1', expires_at: NOW_S + 3600 }),
    );
    const fn = vi.fn(async (url: string) =>
      url === '/api/auth/refresh'
        ? { ok: false, status: 401, json: async () => ({}) }
        : { ok: false, status: 401, json: async () => ({}) },
    );
    vi.stubGlobal('fetch', fn);
    const err = await apiGet('/api/snapshot').catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(401);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
