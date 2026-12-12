import { approvalListResponseSchema, unreadCountSchema } from '@credenciador/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

/** Avisos não lidos (sino do Início). Raiz 'notices': o SSE `aviso:novo` invalida. */
export function useUnreadNotices() {
  return useQuery({
    queryKey: ['notices', 'unread-count'],
    queryFn: () => apiFetch('/notices/unread-count', { schema: unreadCountSchema }),
    refetchInterval: 60_000,
  });
}

/** Pedidos de aprovação pendentes (atalho do líder/admin). Raiz 'approvals'. */
export function usePendingApprovals(enabled: boolean) {
  return useQuery({
    queryKey: ['approvals', 'pending-count'],
    queryFn: () => apiFetch('/approvals', { schema: approvalListResponseSchema, query: { status: 'PENDING' } }),
    enabled,
    refetchInterval: 60_000,
  });
}
