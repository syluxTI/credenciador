import { QueryClient } from '@tanstack/react-query';
import { isApiError } from '@/lib/api';

/** Repete só falhas transitórias (rede/5xx); erros 4xx são definitivos. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  if (!isApiError(error)) return false;
  return error.isNetwork || error.status >= 500;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: shouldRetry,
        // Dados operacionais (contadores, listas, status) se atualizam ao voltar para a aba.
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: { retry: false },
    },
  });
}
