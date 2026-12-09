import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { isAuthError } from './model';

/** Relatórios administrativos mudam devagar (sampler de 60 s, buckets por hora). */
export const ADMIN_POLL_MS = 60000;

/** 401/403 é o gate do operador: repetir não muda nada. Outros erros: uma nova tentativa. */
export function retryUnlessAuth(failureCount: number, error: unknown): boolean {
  return !isAuthError(error) && failureCount < 1;
}

/** GET de um relatório /api/admin/* (todos somente leitura, ver model.ts). */
export function useAdmin(path: string) {
  return useQuery({
    queryKey: ['administracao', path],
    queryFn: ({ signal }) => apiGet<unknown>(path, { signal }),
    refetchInterval: ADMIN_POLL_MS,
    placeholderData: keepPreviousData,
    retry: retryUnlessAuth,
  });
}

export type AdminQuery = ReturnType<typeof useAdmin>;
