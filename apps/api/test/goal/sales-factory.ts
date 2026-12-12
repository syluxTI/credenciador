import type { OrderStatus } from '@credenciador/shared';
import type { TestApp } from '../helpers/index.js';
import { createCustomer } from '../helpers/index.js';

export interface SaleInput {
  eventId: string;
  sellerId: string | null;
  createdById: string;
  productId: string;
  status?: OrderStatus;
  /** Valor total do contrato em centavos (fictício nos testes). */
  totalCents: number;
  items?: number;
  refundedCents?: number;
  paidAt?: Date;
  closedAt?: Date;
}

export async function createProduct(ctx: TestApp, eventId: string, name = 'Produto A', priceCents = 100_000) {
  return ctx.prisma.product.create({
    data: { eventId, name, cashPriceCents: priceCents, installmentPriceCents: priceCents + 10_000 },
  });
}

/** Pedido com status/datas consistentes com os CHECKs do banco. */
export async function createSale(ctx: TestApp, input: SaleInput) {
  const customer = await createCustomer(ctx);
  const status = input.status ?? 'PAID';
  const now = new Date();
  const paid = status === 'PAID' || status === 'CONTRACT_SIGNED';
  const items = input.items ?? 1;
  return ctx.prisma.order.create({
    data: {
      eventId: input.eventId,
      customerId: customer.id,
      channel: 'SELLER',
      status,
      sellerId: input.sellerId,
      createdById: input.createdById,
      subtotalCents: input.totalCents,
      totalCents: input.totalCents,
      refundedCents: input.refundedCents ?? 0,
      closedAt: status === 'OPEN' ? null : (input.closedAt ?? input.paidAt ?? now),
      paidAt: paid ? (input.paidAt ?? now) : null,
      contractSignedAt: status === 'CONTRACT_SIGNED' ? now : null,
      canceledAt: status === 'CANCELED' ? now : null,
      items: {
        create: Array.from({ length: items }, () => ({
          productId: input.productId,
          condition: 'CASH' as const,
          unitPriceCents: Math.max(1, Math.floor(input.totalCents / items)),
        })),
      },
    },
  });
}
