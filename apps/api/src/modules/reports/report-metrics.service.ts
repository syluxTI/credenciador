import { Injectable } from '@nestjs/common';
import {
  type RankingEntry,
  fileUrl,
  PAID_ORDER_STATUSES,
} from '@credenciador/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type ReportContext, instantInRange } from './report-context.js';

const paidStatuses: readonly string[] = PAID_ORDER_STATUSES;

export interface ReportOrder {
  id: string;
  number: number;
  status: string;
  channel: string;
  sellerId: string | null;
  customerId: string;
  subtotalCents: number;
  totalCents: number;
  refundedCents: number;
  createdAt: Date;
  closedAt: Date | null;
  paidAt: Date | null;
  canceledAt: Date | null;
  items: { productId: string; unitPriceCents: number; product: { id: string; name: string; logoKey: string | null; logoFileId: string | null; logoLightFileId: string | null } }[];
}

export const isPaidStatus = (status: string): boolean => paidStatuses.includes(status);
/** Valor pago líquido do pedido (total menos estornos). */
export const netCents = (order: Pick<ReportOrder, 'totalCents' | 'refundedCents'>): number =>
  Math.max(0, order.totalCents - order.refundedCents);

/**
 * Métricas compartilhadas pelos relatórios. A meta vem do GoalService e o ranking geral do RankingService; o ranking
 * restrito ao time do líder (relatório de vendas) é calculado aqui.
 */
@Injectable()
export class ReportMetricsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pedidos do evento (opcionalmente só de certas tags). Volume do evento é pequeno: o recorte por dia é feito em memória. */
  async loadOrders(eventId: string, sellerIds: string[] | null): Promise<ReportOrder[]> {
    return this.prisma.order.findMany({
      // Pedido aberto (ou cancelado antes de fechar) ainda não tem a tag do vendedor: vale quem o criou.
      where: {
        eventId,
        ...(sellerIds ? { OR: [{ sellerId: { in: sellerIds } }, { sellerId: null, createdById: { in: sellerIds } }] } : {}),
      },
      select: {
        id: true,
        number: true,
        status: true,
        channel: true,
        sellerId: true,
        customerId: true,
        subtotalCents: true,
        totalCents: true,
        refundedCents: true,
        createdAt: true,
        closedAt: true,
        paidAt: true,
        canceledAt: true,
        items: { select: { productId: true, unitPriceCents: true, product: { select: { id: true, name: true, logoKey: true, logoFileId: true, logoLightFileId: true } } } },
      },
    });
  }

  /** Pedidos pagos (PAID/CONTRACT_SIGNED) com recebimento no período. */
  paidIn(orders: ReportOrder[], ctx: ReportContext): ReportOrder[] {
    return orders.filter((order) => isPaidStatus(order.status) && instantInRange(order.paidAt, ctx));
  }

  async ranking(orders: ReportOrder[], ctx: ReportContext, meId: string, limit = 10): Promise<RankingEntry[]> {
    const paid = this.paidIn(orders, ctx).filter((order) => order.sellerId);
    const bySeller = new Map<string, { paidCents: number; itemCount: number; orderCount: number }>();
    for (const order of paid) {
      const row = bySeller.get(order.sellerId as string) ?? { paidCents: 0, itemCount: 0, orderCount: 0 };
      row.paidCents += netCents(order);
      row.itemCount += order.items.length;
      row.orderCount += 1;
      bySeller.set(order.sellerId as string, row);
    }
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...bySeller.keys()] } },
      select: { id: true, displayName: true, photoFileId: true },
    });
    const byId = new Map(users.map((user) => [user.id, user]));
    return [...bySeller.entries()]
      .sort((a, b) => b[1].paidCents - a[1].paidCents || b[1].itemCount - a[1].itemCount)
      .slice(0, limit)
      .map(([userId, row], index) => ({
        position: index + 1,
        userId,
        displayName: byId.get(userId)?.displayName ?? 'Pessoa removida',
        photoUrl: byId.get(userId)?.photoFileId ? fileUrl(byId.get(userId)?.photoFileId as string) : null,
        paidCents: row.paidCents,
        itemCount: row.itemCount,
        orderCount: row.orderCount,
        isMe: userId === meId,
      }));
  }
}
