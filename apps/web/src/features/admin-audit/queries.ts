import { auditLogListResponseSchema, userListResponseSchema, type ListAuditLogsInput } from '@credenciador/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch, type QueryParams } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export function useAuditLogs(params: ListAuditLogsInput) {
  return useQuery({
    queryKey: queryKeys.audit.list(params as QueryParams),
    queryFn: ({ signal }) =>
      apiFetch('/audit-logs', { query: params as QueryParams, schema: auditLogListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });
}

/** Equipe para o filtro "Usuário" (GET /users, só ADMIN). */
export function useStaffOptions() {
  return useQuery({
    queryKey: queryKeys.users.list({ scope: 'audit-filter', pageSize: 100 }),
    queryFn: ({ signal }) =>
      apiFetch('/users', { query: { pageSize: 100, sort: 'name' }, schema: userListResponseSchema, signal }),
    staleTime: 60_000,
  });
}
