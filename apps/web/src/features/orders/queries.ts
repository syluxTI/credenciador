import {
  cancellationRequestSchema,
  discountRequestSchema,
  orderDetailSchema,
  orderListResponseSchema,
  participantDetailSchema,
  userListResponseSchema,
  whatsappComposeSchema,
  whatsappContactCreatedSchema,
  type ConfirmDownPaymentRequest,
  type CreateOrderInput,
  type OrderItemInput,
  type OrderStatus,
  type ReportPeriod,
  type RequestCancellationRequest,
  type RequestDiscountRequest,
  type UpdateOrderPricesRequest,
} from '@credenciador/shared';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, isApiError } from '@/lib/api';

/** Só o que o cabeçalho do pedido usa da ficha (nome e faixa). */
const participantHeaderSchema = participantDetailSchema.pick({ customerId: true, name: true, category: true });

/** Raiz 'orders': o SSE `pedido:atualizado` invalida este domínio sozinho (lib/sse-invalidation). */
export const orderKeys = {
  all: ['orders'] as const,
  detail: (id: string) => ['orders', 'detail', id] as const,
  customer: (id: string) => ['orders', 'customer', id] as const,
  sellers: () => ['orders', 'sellers'] as const,
};

const SALES_PAGE_SIZE = 20;

/** Vendas realizadas (GET /orders, escopo do perfil), paginadas. Sob a raiz 'orders': o SSE as atualiza. */
export function useSalesList(params: { period: ReportPeriod; status: OrderStatus | null; q: string; sellerId?: string | null }) {
  return useInfiniteQuery({
    queryKey: ['orders', 'sales-list', params] as const,
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      apiFetch('/orders', {
        query: {
          scope: 'ALL',
          period: params.period,
          page: pageParam,
          pageSize: SALES_PAGE_SIZE,
          ...(params.status ? { status: params.status } : {}),
          ...(params.q ? { q: params.q } : {}),
          ...(params.sellerId ? { sellerId: params.sellerId } : {}),
        },
        schema: orderListResponseSchema,
        signal,
      }),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}

export function useOrder(orderId: string | undefined) {
  return useQuery({
    queryKey: orderKeys.detail(orderId ?? ''),
    queryFn: ({ signal }) => apiFetch(`/orders/${orderId}`, { schema: orderDetailSchema, signal }),
    enabled: Boolean(orderId),
  });
}

/** Cabeçalho do pedido novo: nome e faixa do participante (a API devolve o documento sempre mascarado). */
export function useOrderCustomer(customerId: string | null) {
  return useQuery({
    queryKey: orderKeys.customer(customerId ?? ''),
    queryFn: ({ signal }) => apiFetch(`/participants/${customerId}`, { schema: participantHeaderSchema, signal }),
    enabled: Boolean(customerId),
  });
}

/** Invalida os pedidos e as vagas do cardápio (fechar consome vaga). */
function useRefreshOrders() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: orderKeys.all }),
      client.invalidateQueries({ queryKey: ['products'] }),
    ]);
}

export function useCreateOrder() {
  return useMutation({
    mutationFn: (body: CreateOrderInput) => apiFetch('/orders', { method: 'POST', body, schema: orderDetailSchema }),
  });
}

export function useUpdateOrderItems(orderId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (items: OrderItemInput[]) =>
      apiFetch(`/orders/${orderId}/items`, { method: 'PUT', body: { items }, schema: orderDetailSchema }),
    onSuccess: (order) => client.setQueryData(orderKeys.detail(order.id), order),
  });
}

/** Marca/desmarca o sócio (+30%); a API recalcula o pedido e devolve o detalhe novo. */
export function useSetOrderPartner(orderId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (includesPartner: boolean) =>
      apiFetch(`/orders/${orderId}/partner`, { method: 'PUT', body: { includesPartner }, schema: orderDetailSchema }),
    onSuccess: (order) => {
      client.setQueryData(orderKeys.detail(order.id), order);
      void client.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}

export function useSetOrderSecondSeat(orderId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (includesSecondSeat: boolean) =>
      apiFetch(`/orders/${orderId}/second-seat`, { method: 'PUT', body: { includesSecondSeat }, schema: orderDetailSchema }),
    onSuccess: (order) => {
      client.setQueryData(orderKeys.detail(order.id), order);
      void client.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}

export function useUpdateOrderPrices(orderId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateOrderPricesRequest) =>
      apiFetch(`/orders/${orderId}/prices`, { method: 'PUT', body, schema: orderDetailSchema }),
    onSuccess: (order) => {
      client.setQueryData(orderKeys.detail(order.id), order);
      void client.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}

/** Renova por 7 dias a validade do link do formulário (o link não muda). */
export function useRenewFormLink(orderId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch(`/orders/${orderId}/form-link/renew`, { method: 'POST', schema: orderDetailSchema }),
    onSuccess: (order) => {
      client.setQueryData(orderKeys.detail(order.id), order);
      void client.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}

export function useCloseOrder() {
  const refresh = useRefreshOrders();
  return useMutation({
    mutationFn: (orderId: string) => apiFetch(`/orders/${orderId}/close`, { method: 'POST', schema: orderDetailSchema }),
    onSuccess: () => refresh(),
  });
}

export function useDiscardOrder() {
  const refresh = useRefreshOrders();
  return useMutation({
    mutationFn: (orderId: string) => apiFetch(`/orders/${orderId}/discard`, { method: 'POST', schema: orderDetailSchema }),
    onSuccess: () => refresh(),
  });
}

export function useRequestDiscount(orderId: string) {
  const refresh = useRefreshOrders();
  return useMutation({
    mutationFn: (body: RequestDiscountRequest) =>
      apiFetch(`/orders/${orderId}/discount-requests`, { method: 'POST', body, schema: discountRequestSchema }),
    onSuccess: () => refresh(),
  });
}

export function useWithdrawDiscount() {
  const refresh = useRefreshOrders();
  return useMutation({
    mutationFn: (requestId: string) =>
      apiFetch(`/discount-requests/${requestId}/withdraw`, { method: 'POST', schema: discountRequestSchema }),
    onSuccess: () => refresh(),
  });
}

export function useRequestCancellation(orderId: string) {
  const refresh = useRefreshOrders();
  return useMutation({
    mutationFn: (body: RequestCancellationRequest) =>
      apiFetch(`/orders/${orderId}/cancellation-requests`, { method: 'POST', body, schema: cancellationRequestSchema }),
    onSuccess: () => refresh(),
  });
}

export function useChangeSeller(orderId: string) {
  const refresh = useRefreshOrders();
  return useMutation({
    mutationFn: (body: { sellerId: string | null; reason: string }) =>
      apiFetch(`/orders/${orderId}/seller`, { method: 'PATCH', body, schema: orderDetailSchema }),
    onSuccess: () => refresh(),
  });
}

export function useMarkContractSigned() {
  const refresh = useRefreshOrders();
  return useMutation({
    mutationFn: (orderId: string) =>
      apiFetch(`/orders/${orderId}/contract-signed`, { method: 'POST', schema: orderDetailSchema }),
    onSuccess: () => refresh(),
  });
}

/** Pessoas para a troca de tag (ADMIN); só carrega quando o painel de troca abre. */
export function useSellerChoices(enabled: boolean) {
  return useQuery({
    queryKey: orderKeys.sellers(),
    queryFn: ({ signal }) =>
      apiFetch('/users', { schema: userListResponseSchema, query: { pageSize: 100, status: 'ACTIVE' }, signal }),
    enabled,
    staleTime: 60_000,
  });
}

/** "Enviar formulário no WhatsApp": abre o WhatsApp com o modelo certo e registra o contato. */
export async function composeFormReminder(customerId: string, orderId: string) {
  const compose = await apiFetch(`/participants/${customerId}/whatsapp`, {
    schema: whatsappComposeSchema,
    query: { orderId },
  });
  const template =
    compose.templates.find((item) => item.isSuggested) ??
    compose.templates.find((item) => item.suggestion === 'ORDER_CLOSED') ??
    compose.templates.find((item) => item.suggestion === 'FORM_REMINDER') ??
    compose.templates[0];
  return { compose, template };
}

export function registerWhatsappContact(customerId: string, templateId: string | null, orderId: string) {
  return apiFetch('/whatsapp-contacts', {
    method: 'POST',
    body: { customerId, templateId, orderId },
    schema: whatsappContactCreatedSchema,
    // No app instalado (Android) o WhatsApp abre na própria janela: o registro não pode cair com a navegação.
    keepalive: true,
  });
}

/** "14h31". */
export function hourLabel(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'America/Sao_Paulo',
  }).format(date);
  return parts.replace(':', 'h');
}

/** Mensagem de erro de pedido: o bloqueio de segundo vendedor diz quem e quando; o resto vem da API. */
export function orderErrorMessage(error: unknown, fallback = 'Não foi possível concluir. Tente novamente.'): string {
  if (!isApiError(error)) return fallback;
  if (error.code === 'PRODUCT_ALREADY_CLAIMED') {
    const meta = (error.meta ?? {}) as { sellerName?: string; closedAt?: string; orderNumber?: number };
    const who = meta.sellerName ?? 'outro vendedor';
    const at = hourLabel(meta.closedAt);
    return `Já atribuído a ${who}${at ? ` às ${at}` : ''}. Este cliente já fechou este produto com outra tag.`;
  }
  return error.message || fallback;
}

/** Troca os itens de um pedido aberto (usado quando o pedido já foi criado e o vendedor mudou a escolha). */
export function putOrderItems(orderId: string, items: OrderItemInput[]) {
  return apiFetch(`/orders/${orderId}/items`, { method: 'PUT', body: { items }, schema: orderDetailSchema });
}

/** Confirma o que já foi pago como ENTRADA: o restante será pago em parcelas fora do caixa. */
export function useConfirmDownPayment(orderId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ConfirmDownPaymentRequest) =>
      apiFetch(`/orders/${orderId}/down-payment`, { method: 'POST', body, schema: orderDetailSchema }),
    onSuccess: () => {
      void client.invalidateQueries({
        predicate: (q) => ['orders', 'approvals', 'payments', 'my-sales', 'goal', 'ranking'].includes(String(q.queryKey[0])),
      });
    },
  });
}
