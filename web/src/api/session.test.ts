import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshSession } from './session';

const KEY = '_cypher65_auth_session';

beforeEach(() => {
  // Mesmo armazenamento em memória do client.test.ts (o jsdom daqui não traz localStorage).
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
  });
});

afterEach(() => vi.unstubAllGlobals());

function stubRefresh(onFetch: () => void) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      onFetch();
      return new Response(JSON.stringify({ access_token: 'new', expires_at: 9999999999 }), { status: 200 });
    }),
  );
}

describe('refreshSession', () => {
  it('grava o token novo quando a sessão não mudou', async () => {
    localStorage.setItem(KEY, JSON.stringify({ access_token: 'old', refresh_token: 'r1' }));
    stubRefresh(() => {});
    expect(await refreshSession()).toBe(true);
    expect(JSON.parse(localStorage.getItem(KEY)!).access_token).toBe('new');
  });

  it('logout durante a troca: não ressuscita a sessão', async () => {
    localStorage.setItem(KEY, JSON.stringify({ access_token: 'old', refresh_token: 'r1' }));
    stubRefresh(() => localStorage.removeItem(KEY));
    expect(await refreshSession()).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('troca de conta durante a troca: mantém a conta nova', async () => {
    localStorage.setItem(KEY, JSON.stringify({ access_token: 'old', refresh_token: 'r1' }));
    const other = JSON.stringify({ access_token: 'b', refresh_token: 'r2' });
    stubRefresh(() => localStorage.setItem(KEY, other));
    expect(await refreshSession()).toBe(false);
    expect(localStorage.getItem(KEY)).toBe(other);
  });
});
