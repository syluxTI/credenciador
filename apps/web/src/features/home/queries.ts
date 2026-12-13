import { approvalListResponseSchema } from '@credenciador/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

/** Pedidos de aprovação pendentes (atalho do líder/admin). Raiz 'approvals'. */
export function usePendingApprovals(enabled: boolean) {
  return useQuery({
    queryKey: ['approvals', 'pending-count'],
    queryFn: () => apiFetch('/approvals', { schema: approvalListResponseSchema, query: { status: 'PENDING' } }),
    enabled,
    refetchInterval: 60_000,
  });
}
