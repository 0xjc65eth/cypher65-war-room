import { getAuthToken, hasRefreshToken, refreshSession } from './session';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message?: string) {
    super(message ?? `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
  }
}

function send(path: string, init: RequestInit | undefined, token: string | null) {
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(path, { ...init, method: 'GET', headers, credentials: 'same-origin' });
}

export async function apiGet<T>(path: string, init?: RequestInit): Promise<T> {
  let token = getAuthToken();
  // Access token vencido com refresh guardado: renova antes de pedir.
  if (!token && hasRefreshToken() && (await refreshSession())) token = getAuthToken();
  let res = await send(path, init, token);
  // 401 com sessão renovável: uma troca e uma nova tentativa, nunca mais que isso.
  if (res.status === 401 && hasRefreshToken() && (await refreshSession())) {
    res = await send(path, init, getAuthToken());
  }
  if (!res.ok) throw new ApiError(res.status);
  return (await res.json()) as T;
}
