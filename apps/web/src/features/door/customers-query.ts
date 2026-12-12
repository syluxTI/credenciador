import { doorCustomerListResponseSchema, type DoorPresenceFilter } from '@credenciador/shared';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

const PAGE_SIZE = 30;

/** Lista de clientes do credenciador (paginada por nome), com busca e filtro de presença. */
export function useDoorCustomers(params: { q: string; presence: DoorPresenceFilter }) {
  return useInfiniteQuery({
    queryKey: ['door', 'customers', params],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      apiFetch('/customers/door-list', {
        query: { page: pageParam, pageSize: PAGE_SIZE, presence: params.presence, ...(params.q ? { q: params.q } : {}) },
        schema: doorCustomerListResponseSchema,
        signal,
      }),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}
