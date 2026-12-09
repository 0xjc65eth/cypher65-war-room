// Lê a sessão que o painel legado grava (static/src/38-billing-auth.js).
// Regra espelhada de authSessionValid/authIsExpired: token presente, expires_at
// presente (segundos unix) e agora < expires_at - 30s. Qualquer falha -> null.
const AUTH_SESSION_KEY = '_cypher65_auth_session';
const SAFETY_MARGIN_S = 30;

export function getAuthToken(nowMs: number = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const session: unknown = JSON.parse(raw);
    if (typeof session !== 'object' || session === null) return null;
    const { access_token: token, expires_at: expiresAt } = session as Record<string, unknown>;
    if (typeof token !== 'string' || token === '') return null;
    if (!expiresAt) return null;
    const expiresSec = Number(expiresAt);
    if (!Number.isFinite(expiresSec)) return null;
    const nowSec = Math.floor(nowMs / 1000);
    return nowSec < expiresSec - SAFETY_MARGIN_S ? token : null;
  } catch {
    return null;
  }
}

type StoredSession = Record<string, unknown> & { refresh_token?: unknown };

function readSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    const s: unknown = raw ? JSON.parse(raw) : null;
    return typeof s === 'object' && s !== null ? (s as StoredSession) : null;
  } catch {
    return null;
  }
}

let inflight: Promise<boolean> | null = null;

/**
 * Troca o refresh token por um access token novo, no mesmo formato que o
 * painel legado grava (38-billing-auth.js:authRefresh). Uma troca por vez.
 */
export function refreshSession(): Promise<boolean> {
  if (inflight) return inflight;
  const session = readSession();
  const refresh = session?.refresh_token;
  if (!session || typeof refresh !== 'string' || refresh === '') return Promise.resolve(false);
  inflight = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
        credentials: 'same-origin',
      });
      if (!res.ok) return false;
      const data = (await res.json()) as Record<string, unknown>;
      if (typeof data.access_token !== 'string' || !data.access_token) return false;
      // Logout ou troca de conta durante a troca: não ressuscitar a sessão antiga.
      if (readSession()?.refresh_token !== refresh) return false;
      localStorage.setItem(
        AUTH_SESSION_KEY,
        JSON.stringify({
          ...session,
          access_token: data.access_token,
          expires_at: data.expires_at,
          tenant_id: data.tenant_id ?? session.tenant_id,
        }),
      );
      return true;
    } catch {
      return false;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function hasRefreshToken(): boolean {
  const r = readSession()?.refresh_token;
  return typeof r === 'string' && r !== '';
}
