// Nome da conta para o rodapé. Só exibição: lê a claim `username` do access
// token que o painel legado guarda; não valida nada (o servidor valida).
const AUTH_SESSION_KEY = '_cypher65_auth_session';

export function sessionUsername(): string | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    const token: unknown = raw ? (JSON.parse(raw) as Record<string, unknown>).access_token : null;
    if (typeof token !== 'string') return null;
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const name: unknown = (JSON.parse(json) as Record<string, unknown>).username;
    return typeof name === 'string' && name.trim() ? name.trim() : null;
  } catch {
    return null;
  }
}
