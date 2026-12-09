// Leituras GET das seções de Eventos. Nada aqui escreve, envia comando ou abre SSE.
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { retryUnlessAuth } from '../../alerts/api';
import type { ChartId, Range } from './chartModel';
import type { FleetSummary } from './liveModel';

export const SUMMARY_POLL_MS = 15000;
export const CHART_POLL_MS = 30000;

/** /api/axe-fleet/summary — a mesma leitura do Fleet Command Center legado. */
export function useFleetSummary() {
  return useQuery({
    queryKey: ['axe-fleet', 'summary'],
    queryFn: ({ signal }) => apiGet<FleetSummary>('/api/axe-fleet/summary', { signal }),
    refetchInterval: SUMMARY_POLL_MS,
    retry: retryUnlessAuth,
  });
}

/** /api/chart-data — histórico de um gráfico; trocar o intervalo não mostra dado de outro intervalo. */
export function useChartData(chart: ChartId, range: Range) {
  return useQuery({
    queryKey: ['chart-data', chart, range],
    queryFn: ({ signal }) =>
      apiGet<unknown>(`/api/chart-data?chart=${encodeURIComponent(chart)}&range=${encodeURIComponent(range)}`, { signal }),
    refetchInterval: CHART_POLL_MS,
    retry: retryUnlessAuth,
  });
}
