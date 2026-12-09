import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { isAuthError, type ChartData } from './model';

export const CHART_POLL_MS = 30000;

/** 401/403 é sessão/escopo: repetir não muda nada. Outros erros: uma nova tentativa. */
export function retryUnlessAuth(failureCount: number, error: unknown): boolean {
  if (isAuthError(error)) return false;
  return failureCount < 1;
}

/**
 * Séries da sessão ao vivo (app.py api_chart_data). range=1h sempre: 30d/all
 * respondem 402 (PRO) e as séries cum_p/share_dist ignoram a janela.
 */
export function useSessionChart(chart: 'cum_p' | 'share_dist') {
  return useQuery({
    queryKey: ['modelos', 'chart-data', chart],
    queryFn: ({ signal }) => apiGet<ChartData>(`/api/chart-data?chart=${chart}&range=1h`, { signal }),
    refetchInterval: CHART_POLL_MS,
    placeholderData: keepPreviousData,
    retry: retryUnlessAuth,
  });
}
