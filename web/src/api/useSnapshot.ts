import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiGet, type ApiError } from './client';
import type { Snapshot } from './types';

export const POLL_MS = 15000;

export interface UseSnapshotResult {
  data?: Snapshot;
  error?: ApiError | Error;
  /** Instante (ms) da última resposta bem-sucedida; null antes da primeira. */
  lastOkAtMs: number | null;
}

export function useSnapshot(): UseSnapshotResult {
  const query = useQuery<Snapshot, ApiError | Error>({
    queryKey: ['snapshot'],
    queryFn: ({ signal }) => apiGet<Snapshot>('/api/snapshot', { signal }),
    refetchInterval: POLL_MS,
    placeholderData: keepPreviousData,
    retry: false,
  });

  // dataUpdatedAt só avança em sucesso (0 = nunca); erro mantém o último dado bom.
  const lastOkAtMs = query.dataUpdatedAt > 0 ? query.dataUpdatedAt : null;

  return {
    data: query.data,
    error: query.error ?? undefined,
    lastOkAtMs,
  };
}
