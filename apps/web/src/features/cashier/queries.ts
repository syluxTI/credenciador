import {
  orderDetailSchema,
  orderListResponseSchema,
  participantDetailSchema,
  type ListOrdersInput,
  type OrderDetail,
} from '@credenciador/shared';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch, type QueryParams } from '@/lib/api';

/** Fila do caixa: pedidos fechados aguardando pagamento, os mais antigos primeiro (GET /orders). */
export function useCashierQueue(params: Pick<ListOrdersInput, 'q' | 'customerId' | 'pageSize'>) {
  const query = { scope: 'CASHIER_QUEUE', ...params } satisfies ListOrdersInput;
  return useQuery({
    queryKey: ['orders', 'cashier-queue', query],
    queryFn: ({ signal }) =>
      apiFetch('/orders', { query: query as QueryParams, schema: orderListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });
}

/** Pedido completo (mesma chave de cache das telas de pedido). */
export function useOrderDetail(orderId: string | undefined) {
  return useQuery({
    queryKey: ['orders', 'detail', orderId],
    queryFn: ({ signal }): Promise<OrderDetail> =>
      apiFetch(`/orders/${orderId}`, { schema: orderDetailSchema, signal }),
    enabled: Boolean(orderId),
  });
}

/** "Ler crachá": acha o participante pelo QR (não faz check-in). */
export function useLookupBadge() {
  return useMutation({
    mutationFn: (payload: string) =>
      apiFetch('/participants/lookup-qr', { method: 'POST', body: { payload }, schema: participantDetailSchema }),
  });
}
