import {
  accessMessageSchema,
  accessMessagesOverviewSchema,
  batchCreateUsersResponseSchema,
  bulkAccessMessagesResponseSchema,
  cancelAccessMessagesResponseSchema,
  type BulkAccessMessagesRequest,
  createStaffUserResponseSchema,
  inviteLinkSchema,
  leaderListResponseSchema,
  staffUserDetailSchema,
  staffUserSchema,
  userListResponseSchema,
  type CreateStaffUserInput,
  type ListUsersInput,
  type UpdateStaffUserInput,
} from '@credenciador/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, apiUpload } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export const useUsers = (params: ListUsersInput) =>
  useQuery({
    queryKey: queryKeys.users.list(params as Record<string, string | number | undefined>),
    queryFn: ({ signal }) =>
      apiFetch('/users', { query: params as Record<string, string | number | undefined>, schema: userListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });

export const useUser = (id: string) =>
  useQuery({
    queryKey: queryKeys.users.detail(id),
    queryFn: ({ signal }) => apiFetch(`/users/${id}`, { schema: staffUserDetailSchema, signal }),
  });

export const useLeaders = () =>
  useQuery({
    queryKey: [...queryKeys.users.all, 'leaders'],
    queryFn: ({ signal }) => apiFetch('/users/leaders', { schema: leaderListResponseSchema, signal }),
    staleTime: 60_000,
  });

export function useCreateUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateStaffUserInput) =>
      apiFetch('/users', { method: 'POST', body, schema: createStaffUserResponseSchema }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.users.all }),
  });
}

export function useUpdateUser(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateStaffUserInput) => apiFetch(`/users/${id}`, { method: 'PATCH', body, schema: staffUserSchema }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.users.all }),
  });
}

export type UserAction = 'block' | 'unblock' | 'deactivate' | 'reactivate';

export function useUserAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: UserAction }) =>
      apiFetch(`/users/${id}/${action}`, { method: 'POST', schema: staffUserSchema }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.users.all }),
  });
}

/** Gera ou reenvia o convite (o anterior é revogado). O link só aparece nesta resposta. */
export function useInvite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/users/${id}/invite`, { method: 'POST', schema: inviteLinkSchema }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.users.all }),
  });
}

export function useBatchCreate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return apiUpload('/users/batch', form, { schema: batchCreateUsersResponseSchema });
    },
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.users.all }),
  });
}

/** Chave dentro de users.all: invalidar a lista de usuários também atualiza o painel de envios. */
export const ACCESS_OVERVIEW_KEY = [...queryKeys.users.all, 'access-messages'] as const;

/** Painel de envios em massa. Enquanto houver fila (ou envio em curso), atualiza a cada 3 s. */
export function useAccessMessagesOverview(enabled: boolean) {
  return useQuery({
    queryKey: ACCESS_OVERVIEW_KEY,
    queryFn: ({ signal }) => apiFetch('/users/access-messages', { schema: accessMessagesOverviewSchema, signal }),
    enabled,
    staleTime: 0,
    refetchInterval: (query) => {
      const queue = query.state.data?.queue;
      return queue && queue.queued + queue.sending > 0 ? 3_000 : false;
    },
  });
}

export function useBulkAccessMessages() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch('/users/access-messages/bulk', {
        method: 'POST',
        body: { confirm: 'ENVIAR' satisfies BulkAccessMessagesRequest['confirm'] },
        schema: bulkAccessMessagesResponseSchema,
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.users.all }),
  });
}

export function useCancelAccessMessages() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch('/users/access-messages/cancel', { method: 'POST', schema: cancelAccessMessagesResponseSchema }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.users.all }),
  });
}

/** Envio de acesso (convite novo) para uma pessoa. 409 traz o motivo em pt-BR. */
export function useSendAccessMessage(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch(`/users/${id}/access-message`, { method: 'POST', schema: accessMessageSchema }),
    onSuccess: () => void client.invalidateQueries({ queryKey: queryKeys.users.all }),
  });
}
