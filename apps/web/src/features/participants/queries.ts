import {
  participantDetailSchema,
  participantListResponseSchema,
  revealParticipantDocumentResponseSchema,
  ticketCategoryListResponseSchema,
  type ParticipantDetail,
  type ListParticipantsInput,
} from '@credenciador/shared';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCurrentEvent } from '@/features/events/queries';
import { apiFetch } from '@/lib/api';

/** Raiz 'participants': o tempo real (checkin:novo, pedido:atualizado) invalida estas consultas sozinho. */
export const participantKeys = {
  all: ['participants'] as const,
  list: (params: object) => ['participants', 'list', params] as const,
  detail: (id: string) => ['participants', 'detail', id] as const,
  categories: (eventId: string) => ['participants', 'categories', eventId] as const,
};

const PAGE_SIZE = 30;

export function useParticipantList(params: Omit<ListParticipantsInput, 'page' | 'pageSize'>) {
  return useInfiniteQuery({
    queryKey: participantKeys.list(params),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      apiFetch('/participants', {
        query: { ...params, page: pageParam, pageSize: PAGE_SIZE },
        schema: participantListResponseSchema,
        signal,
      }),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}

/** Categorias do evento com a contagem de ativos de hoje (chips VIP/Gold/Silver). */
export function useParticipantCategories() {
  const event = useCurrentEvent();
  const eventId = event.data?.id ?? '';
  return useQuery({
    queryKey: participantKeys.categories(eventId),
    queryFn: ({ signal }) =>
      apiFetch(`/events/${eventId}/categories`, { schema: ticketCategoryListResponseSchema, signal }),
    enabled: eventId !== '',
    staleTime: 30_000,
  });
}

export function useParticipant(customerId: string, enabled = true) {
  return useQuery({
    queryKey: participantKeys.detail(customerId),
    queryFn: ({ signal }) => apiFetch(`/participants/${customerId}`, { schema: participantDetailSchema, signal }),
    enabled: enabled && customerId !== '',
  });
}

export function lookupParticipantByQr(payload: string): Promise<ParticipantDetail> {
  return apiFetch('/participants/lookup-qr', { method: 'POST', body: { payload }, schema: participantDetailSchema });
}

export function useUpdateParticipantPhone(customerId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (phone: string) =>
      apiFetch(`/participants/${customerId}/phone`, { method: 'PATCH', body: { phone }, schema: participantDetailSchema }),
    onSuccess: (detail) => {
      client.setQueryData(participantKeys.detail(customerId), detail);
      // O WhatsApp muda o número usado nas mensagens (inclusive o "Enviar formulário" já preparado nos pedidos).
      void client.invalidateQueries({ queryKey: ['participants', 'whatsapp', customerId] });
      void client.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'orders' && q.queryKey[2] === 'form-reminder' });
    },
  });
}

/** CPF completo: ação explícita e auditada; o resultado fica só em memória do componente. */
export function useRevealParticipantDocument(customerId: string) {
  return useMutation({
    mutationFn: () =>
      apiFetch(`/participants/${customerId}/reveal-document`, {
        method: 'POST',
        schema: revealParticipantDocumentResponseSchema,
      }),
  });
}
