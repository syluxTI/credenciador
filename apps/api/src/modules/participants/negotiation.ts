import type { Negotiation, NegotiationState } from '@credenciador/shared';

type OrderStatusLike = 'OPEN' | 'CLOSED' | 'FORM_FILLED' | 'PAYMENT_REVIEW' | 'PAID' | 'CONTRACT_SIGNED' | 'CANCELED';

/** Selo "pago" do cliente: inclui o pagamento em aprovação (PAYMENT_REVIEW). */
export const PAID_STATUSES = ['PAYMENT_REVIEW', 'PAID', 'CONTRACT_SIGNED'] as const;
export const CLOSED_STATUSES = ['CLOSED', 'FORM_FILLED'] as const;

/** Pedido com o necessário para o selo de negociação. */
export interface NegotiationOrder {
  id: string;
  number: number;
  status: OrderStatusLike;
  createdAt: Date;
  seller: { id: string; displayName: string } | null;
}

function rank(status: OrderStatusLike): number {
  if (status === 'PAYMENT_REVIEW' || status === 'PAID' || status === 'CONTRACT_SIGNED') return 3;
  if (status === 'CLOSED' || status === 'FORM_FILLED') return 2;
  if (status === 'OPEN') return 1;
  return 0;
}

export function stateOf(status: OrderStatusLike): NegotiationState {
  const value = rank(status);
  return value === 3 ? 'PAID' : value === 2 ? 'CLOSED' : value === 1 ? 'OPEN' : 'FREE';
}

/** Pedido mais avançado (cancelados não contam; empate: o mais recente). */
export function mostAdvancedOrder<T extends NegotiationOrder>(orders: readonly T[]): T | null {
  let best: T | null = null;
  for (const order of orders) {
    if (rank(order.status) === 0) continue;
    if (!best || rank(order.status) > rank(best.status) || (rank(order.status) === rank(best.status) && order.createdAt > best.createdAt)) {
      best = order;
    }
  }
  return best;
}

export function toNegotiation(orders: readonly NegotiationOrder[]): Negotiation {
  const order = mostAdvancedOrder(orders);
  if (!order) return { state: 'FREE', sellerDisplayName: null, sellerId: null, orderId: null, orderNumber: null };
  return {
    state: stateOf(order.status),
    sellerDisplayName: order.seller?.displayName ?? null,
    sellerId: order.seller?.id ?? null,
    orderId: order.id,
    orderNumber: order.number,
  };
}
