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
