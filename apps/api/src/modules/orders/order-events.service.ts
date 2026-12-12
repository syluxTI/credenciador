import { Injectable, Logger } from '@nestjs/common';
import type { Role } from '@credenciador/shared';
import { DomainEvents } from '../../core/domain-events/domain-events.service.js';
import { NotificationService } from '../../core/notifications/notification.service.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import { fileUrl } from '@credenciador/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { displayName } from '../../core/customer-view.js';
import { productsLabel } from './order-support.js';

/**
 * Efeitos DEPOIS do commit: SSE, eventos de domínio e avisos. Nunca lançam (falha de entrega não desfaz a venda).
 */
@Injectable()
export class OrderEventsService {
  private readonly logger = new Logger(OrderEventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly domain: DomainEvents,
    private readonly notifications: NotificationService,
  ) {}

  /** Líderes (leader_id) das pessoas dadas. */
  async leadersOf(userIds: readonly (string | null)[]): Promise<string[]> {
    const ids = userIds.filter((id): id is string => id !== null);
    if (ids.length === 0) return [];
    const rows = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { leaderId: true } });
    return rows.map((row) => row.leaderId).filter((id): id is string => id !== null);
  }

  /** `pedido:atualizado` (vendedor da tag, quem criou, líderes, caixa e admin) + `order.changed`. */
  async changed(orderId: string, extraUserIds: readonly string[] = []): Promise<void> {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          number: true,
          status: true,
          sellerId: true,
          createdById: true,
          customerId: true,
          totalCents: true,
          updatedAt: true,
          customer: { select: { name: true } },
        },
      });
      if (!order) return;
      const leaders = await this.leadersOf([order.sellerId, order.createdById, ...extraUserIds]);
      const userIds = [
        ...new Set([order.sellerId, order.createdById, ...leaders, ...extraUserIds].filter((id): id is string => id !== null)),
      ];
      this.realtime.publish(
        'pedido:atualizado',
        {
          orderId: order.id,
          number: order.number,
          status: order.status,
          sellerId: order.sellerId,
          customerId: order.customerId,
          customerName: displayName(order.customer),
          totalCents: order.totalCents,
          updatedAt: order.updatedAt.toISOString(),
        },
        { roles: ['CASHIER', 'ADMIN'] as Role[], userIds },
      );
      this.domain.emit('order.changed', { orderId });
    } catch (error) {
      this.logger.error(`Falha ao publicar o pedido: ${error instanceof Error ? error.message : 'erro'}`);
    }
  }

  /** Pedido quitado: `sale.paid`, `goal.changed`, SSE `venda:paga` e aviso de venda para todos. */
  async salePaid(orderId: string): Promise<void> {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          number: true,
          eventId: true,
          totalCents: true,
          paidAt: true,
          seller: { select: { id: true, displayName: true, photoFileId: true } },
          items: { select: { product: { select: { name: true } } } },
        },
      });
      if (!order) return;
      const label = productsLabel(order.items);
      const text = order.seller ? `${order.seller.displayName} vendeu um ${label}` : `Nova venda de ${label} no caixa`;
      this.realtime.publish(
        'venda:paga',
        {
          orderId: order.id,
          number: order.number,
          sellerId: order.seller?.id ?? null,
          sellerDisplayName: order.seller?.displayName ?? null,
          sellerPhotoUrl: order.seller?.photoFileId ? fileUrl(order.seller.photoFileId) : null,
          productLabel: label,
          totalCents: order.totalCents,
          paidAt: (order.paidAt ?? new Date()).toISOString(),
          text,
        },
        { all: true },
      );
      this.domain.emit('sale.paid', { eventId: order.eventId, orderId: order.id });
      this.domain.emit('goal.changed', { eventId: order.eventId });
      await this.notifications.notify({
        eventId: order.eventId,
        kind: 'SALE',
        body: text,
        metadata: { orderId: order.id },
        url: '/avisos',
      });
    } catch (error) {
      this.logger.error(`Falha ao publicar a venda: ${error instanceof Error ? error.message : 'erro'}`);
    }
  }

  /** Pagamento quitou o saldo: `aprovacao:nova` (kind PAYMENT) + aviso para o líder do vendedor e os ADMINs. */
  async paymentReviewRequested(orderId: string, approvalId: string): Promise<void> {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true, number: true, eventId: true, sellerId: true, seller: { select: { leaderId: true, displayName: true } } },
      });
      if (!order) return;
      const userIds = order.seller?.leaderId && order.seller.leaderId !== order.sellerId ? [order.seller.leaderId] : [];
      const text = `Pagamento do pedido ${order.number} aguardando aprovação`;
      this.realtime.publish(
        'aprovacao:nova',
        {
          kind: 'PAYMENT',
          id: approvalId,
          orderId: order.id,
          orderNumber: order.number,
          requestedByDisplayName: order.seller?.displayName ?? 'Caixa',
          text,
        },
        { roles: ['ADMIN'], userIds },
      );
      await this.notifications.notify({
        eventId: order.eventId,
        kind: 'APPROVAL_REQUESTED',
        body: text,
        audienceRoles: ['ADMIN'],
        targetUserIds: userIds,
        metadata: { orderId: order.id, approvalId, approvalKind: 'PAYMENT' },
        url: '/aprovacoes',
      });
    } catch (error) {
      this.logger.error(`Falha ao avisar a aprovação de pagamento: ${error instanceof Error ? error.message : 'erro'}`);
    }
  }

  /** Decisão do pagamento: `aprovacao:decidida` + aviso para o vendedor e para quem registrou (sem duplicar). */
  async paymentDecided(orderId: string, approvalId: string, approved: boolean, requestedById: string, note: string | null): Promise<void> {
    try {
      const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true, number: true, eventId: true, sellerId: true } });
      if (!order) return;
      const userIds = [...new Set([order.sellerId, requestedById].filter((id): id is string => id !== null))];
      const text = approved
        ? `O pagamento do pedido ${order.number} foi aprovado`
        : `O pagamento do pedido ${order.number} foi recusado: ${note ?? 'sem motivo informado'}`;
      this.realtime.publish('aprovacao:decidida', { kind: 'PAYMENT', id: approvalId, orderId: order.id, approved, text }, { userIds });
      await this.notifications.notify({
        eventId: order.eventId,
        kind: 'APPROVAL_DECIDED',
        body: text,
        targetUserIds: userIds,
        metadata: { orderId: order.id, approvalId, approvalKind: 'PAYMENT' },
        url: `/pedidos/${order.id}`,
      });
    } catch (error) {
      this.logger.error(`Falha ao avisar a decisão do pagamento: ${error instanceof Error ? error.message : 'erro'}`);
    }
  }

  /** A meta mudou (cancelamento, estorno): avisa a fatia da meta. */
  goalChanged(eventId: string): void {
    this.domain.emit('goal.changed', { eventId });
  }
}
