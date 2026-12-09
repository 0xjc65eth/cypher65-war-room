import { useQuery } from '@tanstack/react-query';
import { ApiError, apiGet } from '../api/client';
import type { ActiveAlert, HistoryEntry } from './model';

/** O backend não pagina: pedimos os N mais recentes e avisamos quando o limite é atingido. */
export const ALERTS_LIMIT = 200;
export const ALERTS_POLL_MS = 15000;

/** 401/403 é sessão, não enlace: não adianta repetir. Outros erros: uma nova tentativa. */
export function retryUnlessAuth(failureCount: number, error: unknown): boolean {
  if (isAuthError(error)) return false;
  return failureCount < 1;
}

export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

// Chaves próprias: ['alerts','active'] já é do useActiveAlerts (limit=20) em api/fleet.ts.
export function useAlertList(enabled = true) {
  return useQuery({
    queryKey: ['alerts', 'list', ALERTS_LIMIT],
    queryFn: () => apiGet<{ alerts?: ActiveAlert[] }>(`/api/alerts?limit=${ALERTS_LIMIT}`),
    refetchInterval: ALERTS_POLL_MS,
    retry: retryUnlessAuth,
    enabled,
  });
}

export function useAlertHistory(enabled = true) {
  return useQuery({
    queryKey: ['alerts', 'history', ALERTS_LIMIT],
    queryFn: () => apiGet<{ history?: HistoryEntry[] }>(`/api/alerts/history?limit=${ALERTS_LIMIT}`),
    refetchInterval: ALERTS_POLL_MS,
    retry: retryUnlessAuth,
    enabled,
  });
}
