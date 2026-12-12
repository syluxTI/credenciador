import { Injectable } from '@nestjs/common';
import {
  orderTotalCents,
  formatPercentBps,
  hasAnyRole,
  ROLE_GROUPS,
  type ApprovalItem,
  type ApprovalListResponse,
  type CancellationRequest,
  type DecideApprovalRequest,
  type DecidePaymentApprovalRequest,
  type PaymentApproval,
  type DiscountRequest,
  type ListApprovalsQuery,
  type RequestCancellationRequest,
  type RequestDiscountRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { OrderAccessPolicy } from '../../core/access/order-access.policy.js';
import { TeamScope } from '../../core/access/team-scope.service.js';
import { displayName } from '../../core/customer-view.js';
import { NotificationService } from '../../core/notifications/notification.service.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { FilesService } from '../files/files.service.js';
import { OrderEventsService } from '../orders/order-events.service.js';
import { itemsLabel, lockOrder } from '../orders/order-support.js';
import { toCancellationRequest, toDiscountRequest, toPaymentApproval } from '../orders/order-view.service.js';
import { TicketUpgradeService } from '../tickets/ticket-upgrade.service.js';

const PERSON = { select: { id: true, displayName: true } } as const;
const REQUEST_INCLUDE = { requestedBy: PERSON, decidedBy: PERSON } as const;
const ORDER_CONTEXT = {
  select: {
    id: true,
    number: true,
    subtotalCents: true,
    includesPartner: true,
    includesSecondSeat: true,
    totalCents: true,
    status: true,
    sellerId: true,
    createdById: true,
    eventId: true,
    customer: { select: { name: true } },
    seller: { select: { displayName: true } },
    items: { select: { condition: true, product: { select: { name: true } } } },
  },
} as const;

const PAYMENT_ORDER = {
  select: {
    ...ORDER_CONTEXT.select,
    formFilledAt: true,
    contractSignedAt: true,
    refundedCents: true,
    balanceInstallments: true,
    balanceNote: true,
    balancePlanConfirmedAt: true,
    payments: {
      include: { registeredBy: PERSON, reconciledBy: PERSON, receiptFile: { select: { mimeType: true } } },
      orderBy: { createdAt: 'asc' },
    },
  },
} as const;

const NOT_FOUND = (message = 'Pedido não encontrado.'): AppException => new AppException('NOT_FOUND', 404, message);
const ALREADY_DECIDED = (): AppException =>
  new AppException('APPROVAL_ALREADY_DECIDED', 409, 'Este pedido já foi decidido ou retirado.');

/** Aprovações (F8, F11, F18): desconto e cancelamento. Líder só decide o próprio time; ninguém decide o próprio pedido. */
@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: OrderAccessPolicy,
    private readonly team: TeamScope,
    private readonly files: FilesService,
    private readonly effects: OrderEventsService,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    private readonly ticketUpgrade: TicketUpgradeService,
  ) {}

  private actor(user: AuthUser) {
    return { userId: user.id, roles: user.roles, label: user.name };
  }

  /** Quem pediu pertence ao escopo do aprovador? (ADMIN: tudo; LEADER: pedidos do time.) */
  private async inScope(
    approver: AuthUser,
    order: { sellerId: string | null; createdById: string },
    requestedById: string,
  ): Promise<boolean> {
    if (hasAnyRole(approver.roles, ROLE_GROUPS.ADMIN)) return true;
    const members = await this.team.memberIds(approver.id);
    return [order.sellerId, order.createdById, requestedById].some((id) => id !== null && members.includes(id));
  }

  /**
   * Cancelamento DIRETO (sem fila de aprovação): ADMIN em qualquer pedido; LEADER nos pedidos do próprio time e nos
   * seus. O pedido de cancelamento nasce e já sai aprovado por quem pediu (fica registrado e auditado).
   */
  private async canCancelDirectly(
    user: AuthUser,
    order: Parameters<OrderAccessPolicy['canManage']>[1],
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (hasAnyRole(user.roles, ROLE_GROUPS.ADMIN)) return true;
    if (!hasAnyRole(user.roles, ['LEADER'])) return false;
    // Mesma regra de "gerir o pedido" (dono, líder do time, admin) usada em permissions.canCancelDirectly.
    return this.policy.canManage(user, order, tx);
  }

  // ── Pedidos de desconto e cancelamento ────────────────────────────────────

  async requestDiscount(orderId: string, input: RequestDiscountRequest, user: AuthUser, request: Request): Promise<DiscountRequest> {
    if (input.percentBps >= 10_000) {
      throw new AppException('VALIDATION_ERROR', 422, 'O desconto precisa ser menor que 100%.', {
        details: [{ path: 'percentBps', message: 'Desconto inválido' }],
      });
    }
    const { row, order } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const found = await tx.order.findUnique({ where: { id: orderId }, select: { ...ORDER_CONTEXT.select } });
      if (!found || !(await this.policy.canView(user, found, tx))) throw NOT_FOUND();
      const canAct = (await this.policy.canManage(user, found, tx)) || hasAnyRole(user.roles, ['CASHIER']);
      if (!canAct) throw new AppException('FORBIDDEN', 403, 'Você não pode pedir desconto neste pedido.');
      if (found.status !== 'OPEN') {
        throw new AppException('ORDER_INVALID_STATE', 409, 'O desconto só pode ser pedido em pedido aberto.');
      }
      const pending = await tx.discountRequest.count({ where: { orderId, status: 'PENDING' } });
      if (pending > 0) throw new AppException('APPROVAL_PENDING', 409, 'Já existe um pedido de desconto aguardando decisão.');
      const created = await tx.discountRequest.create({
        data: { orderId, requestedById: user.id, percentBps: input.percentBps, reason: input.reason },
        include: REQUEST_INCLUDE,
      });
      await this.audit.record(
        {
          action: 'discount.requested',
          outcome: 'SUCCESS',
          actor: this.actor(user),
          entityType: 'discount_request',
          entityId: created.id,
          eventId: found.eventId,
          metadata: { orderId, percentBps: input.percentBps },
          request,
        },
        tx,
      );
      return { row: created, order: found };
    });
    const view = toDiscountRequest(row, order);
    await this.announceRequest('DISCOUNT', view.id, order, user, `${user.displayName} pediu ${formatPercentBps(input.percentBps)} no pedido ${order.number}`);
    await this.effects.changed(orderId);
    return view;
  }

  async requestCancellation(
    orderId: string,
    input: RequestCancellationRequest,
    user: AuthUser,
    request: Request,
  ): Promise<CancellationRequest> {
    const { row, order, direct } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const found = await tx.order.findUnique({ where: { id: orderId }, select: { ...ORDER_CONTEXT.select, refundedCents: true } });
      if (!found || !(await this.policy.canView(user, found, tx))) throw NOT_FOUND();
      if (found.status === 'OPEN' || found.status === 'CANCELED') {
        throw new AppException('ORDER_INVALID_STATE', 409, 'Este pedido não pode ser cancelado no status atual.');
      }
      const pending = await tx.cancellationRequest.count({ where: { orderId, status: 'PENDING' } });
      if (pending > 0) throw new AppException('APPROVAL_PENDING', 409, 'Já existe um pedido de cancelamento aguardando decisão.');
      if (input.kind === 'PARTIAL' && (input.refundCents ?? 0) > found.totalCents - found.refundedCents) {
        throw new AppException('VALIDATION_ERROR', 422, 'O estorno passa do valor do pedido.', {
          details: [{ path: 'refundCents', message: 'O estorno passa do valor do pedido' }],
        });
      }
      const direct = await this.canCancelDirectly(user, found, tx);
      const created = await tx.cancellationRequest.create({
        data: {
          orderId,
          direct,
          kind: input.kind,
          reason: input.reason,
          refundCents: input.kind === 'PARTIAL' ? (input.refundCents ?? null) : (input.refundCents ?? null),
          requestedById: user.id,
        },
        include: REQUEST_INCLUDE,
      });
      await this.audit.record(
        {
          action: 'cancellation.requested',
          outcome: 'SUCCESS',
          actor: this.actor(user),
          entityType: 'cancellation_request',
          entityId: created.id,
          eventId: found.eventId,
          metadata: { orderId, kind: input.kind, refundCents: created.refundCents },
          request,
        },
        tx,
      );
      if (direct) {
        const current = await tx.cancellationRequest.findUniqueOrThrow({
          where: { id: created.id },
          include: { order: { select: { ...ORDER_CONTEXT.select, refundedCents: true, paidAt: true } } },
        });
        const applied = await this.applyCancellationDecision(tx, current, true, 'Cancelamento direto (admin ou líder do time)', user, request);
        return { row: applied.row, order: found, direct: applied };
      }
      return { row: created, order: found, direct: null };
    });
    const view = toCancellationRequest(row, order);
    if (direct) {
      await this.notifyCanceled(direct.order, direct.row.kind);
      if (direct.affectsGoal) this.effects.goalChanged(direct.order.eventId);
      await this.effects.changed(orderId);
      if (direct.sentApprovalId) await this.effects.paymentReviewRequested(orderId, direct.sentApprovalId);
      return view;
    }
    await this.announceRequest('CANCELLATION', view.id, order, user, `${user.displayName} pediu o cancelamento do pedido ${order.number}`);
    await this.effects.changed(orderId);
    return view;
  }

  /** `aprovacao:nova` + aviso para o líder de quem pediu e para os admins. */
  private async announceRequest(
    kind: 'DISCOUNT' | 'CANCELLATION',
    id: string,
    order: { id: string; number: number; eventId: string; sellerId: string | null; createdById: string | null },
    requester: AuthUser,
    text: string,
  ): Promise<void> {
    try {
      const leaders = await this.effects.leadersOf([order.sellerId, order.createdById]);
      const userIds = [...new Set([...(requester.leaderId ? [requester.leaderId] : []), ...leaders])].filter((id) => id !== requester.id);
      this.realtime.publish(
        'aprovacao:nova',
        { kind, id, orderId: order.id, orderNumber: order.number, requestedByDisplayName: requester.displayName, text },
        { roles: ['ADMIN'], userIds },
      );
      await this.notifications.notify({
        eventId: order.eventId,
        kind: 'APPROVAL_REQUESTED',
        body: text,
        audienceRoles: ['ADMIN'],
        targetUserIds: userIds,
        authorId: requester.id,
        metadata: { orderId: order.id, approvalId: id, approvalKind: kind },
        url: '/aprovacoes',
      });
    } catch {
      // A entrega nunca desfaz o pedido.
    }
  }

  async withdrawDiscount(id: string, user: AuthUser, request: Request): Promise<DiscountRequest> {
    const { row, order } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.discountRequest.findUnique({ where: { id }, include: { order: ORDER_CONTEXT } });
      if (!current || !(await this.policy.canView(user, current.order, tx))) throw NOT_FOUND('Pedido de desconto não encontrado.');
      if (current.requestedById !== user.id && !hasAnyRole(user.roles, ROLE_GROUPS.ADMIN)) {
        throw new AppException('FORBIDDEN', 403, 'Só quem pediu (ou o admin) pode retirar o pedido.');
      }
      const done = await tx.discountRequest.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'WITHDRAWN', decidedAt: new Date() },
      });
      if (done.count === 0) throw ALREADY_DECIDED();
      await this.audit.record(
        {
          action: 'discount.withdrawn',
          outcome: 'SUCCESS',
          actor: this.actor(user),
          entityType: 'discount_request',
          entityId: id,
          eventId: current.order.eventId,
          metadata: { orderId: current.orderId },
          request,
        },
        tx,
      );
      const row = await tx.discountRequest.findUniqueOrThrow({ where: { id }, include: REQUEST_INCLUDE });
      return { row, order: current.order };
    });
    await this.effects.changed(order.id);
    return toDiscountRequest(row, order);
  }

  async withdrawCancellation(id: string, user: AuthUser, request: Request): Promise<CancellationRequest> {
    const { row, order } = await this.prisma.$transaction(async (tx) => {
      const current = await tx.cancellationRequest.findUnique({ where: { id }, include: { order: ORDER_CONTEXT } });
      if (!current || !(await this.policy.canView(user, current.order, tx))) throw NOT_FOUND('Pedido de cancelamento não encontrado.');
      if (current.requestedById !== user.id && !hasAnyRole(user.roles, ROLE_GROUPS.ADMIN)) {
        throw new AppException('FORBIDDEN', 403, 'Só quem pediu (ou o admin) pode retirar o pedido.');
      }
      const done = await tx.cancellationRequest.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'WITHDRAWN', decidedAt: new Date() },
      });
      if (done.count === 0) throw ALREADY_DECIDED();
      await this.audit.record(
        {
          action: 'cancellation.withdrawn',
          outcome: 'SUCCESS',
          actor: this.actor(user),
          entityType: 'cancellation_request',
          entityId: id,
          eventId: current.order.eventId,
          metadata: { orderId: current.orderId },
          request,
        },
        tx,
      );
      const row = await tx.cancellationRequest.findUniqueOrThrow({ where: { id }, include: REQUEST_INCLUDE });
      return { row, order: current.order };
    });
    await this.effects.changed(order.id);
    return toCancellationRequest(row, order);
  }

  // ── Fila e decisão (LEADER e ADMIN) ───────────────────────────────────────

  async list(query: ListApprovalsQuery, user: AuthUser): Promise<ApprovalListResponse> {
    const isAdmin = hasAnyRole(user.roles, ROLE_GROUPS.ADMIN);
    const members = isAdmin ? [] : await this.team.memberIds(user.id);
    const scope: Prisma.OrderWhereInput = isAdmin
      ? {}
      : { OR: [{ sellerId: { in: members } }, { createdById: { in: members } }] };
    const requesterScope = (field: 'requestedById'): Record<string, unknown> => (isAdmin ? {} : { OR: [{ [field]: { in: members } }, { order: scope }] });
    const decided = query.status === 'DECIDED';
    const statusFilter = decided ? { status: { not: 'PENDING' as const } } : { status: 'PENDING' as const };
    const take = decided ? 100 : 200;
    const orderBy = decided ? ({ decidedAt: 'desc' } as const) : ({ createdAt: 'asc' } as const);

    // Pagamento: escopo pelo líder do VENDEDOR (venda sem vendedor só ADMIN); nunca o pedido em que a pessoa é o vendedor.
    const paymentScope: Prisma.PaymentApprovalWhereInput = {
      order: {
        AND: [
          isAdmin ? {} : { seller: { leaderId: user.id } },
          { OR: [{ sellerId: null }, { sellerId: { not: user.id } }] },
        ],
      },
    };
    const [discounts, cancellations, payments, pendingDiscounts, pendingCancellations, pendingPayments] = await Promise.all([
      query.kind === 'CANCELLATION'
        ? []
        : this.prisma.discountRequest.findMany({
            where: { ...statusFilter, ...requesterScope('requestedById') },
            include: { ...REQUEST_INCLUDE, order: ORDER_CONTEXT },
            orderBy,
            take,
          }),
      query.kind === 'DISCOUNT'
        ? []
        : this.prisma.cancellationRequest.findMany({
            where: { ...statusFilter, ...requesterScope('requestedById') },
            include: { ...REQUEST_INCLUDE, order: ORDER_CONTEXT },
            orderBy,
            take,
          }),
      query.kind && query.kind !== 'PAYMENT'
        ? []
        : this.prisma.paymentApproval.findMany({
            where: { ...statusFilter, ...paymentScope },
            include: { requestedBy: PERSON, decidedBy: PERSON, order: PAYMENT_ORDER },
            orderBy,
            take,
          }),
      this.prisma.discountRequest.count({ where: { status: 'PENDING', ...requesterScope('requestedById') } }),
      this.prisma.cancellationRequest.count({ where: { status: 'PENDING', ...requesterScope('requestedById') } }),
      this.prisma.paymentApproval.count({ where: { status: 'PENDING', ...paymentScope } }),
    ]);

    const context = (order: (typeof discounts)[number]['order'] | (typeof payments)[number]['order']) => ({
      id: order.id,
      number: order.number,
      customerName: displayName(order.customer),
      itemsLabel: itemsLabel(order.items),
      sellerDisplayName: order.seller?.displayName ?? null,
      totalCents: order.totalCents,
    });
    const items: ApprovalItem[] = [
      ...discounts.map((row) => ({
        kind: 'DISCOUNT' as const,
        request: toDiscountRequest(row, row.order),
        order: context(row.order),
        at: (decided ? row.decidedAt : row.createdAt)?.getTime() ?? 0,
      })),
      ...cancellations.map((row) => ({
        kind: 'CANCELLATION' as const,
        request: toCancellationRequest(row, row.order),
        order: context(row.order),
        at: (decided ? row.decidedAt : row.createdAt)?.getTime() ?? 0,
      })),
      ...payments.map((row) => ({
        kind: 'PAYMENT' as const,
        request: toPaymentApproval(row, row.order, row.order.payments),
        order: context(row.order),
        at: (decided ? row.decidedAt : row.createdAt)?.getTime() ?? 0,
      })),
    ]
      .sort((a, b) => (decided ? b.at - a.at : a.at - b.at))
      .map(({ at: _at, ...item }) => item);

    const pendingCount = pendingDiscounts + pendingCancellations + pendingPayments;
    let teamLabel: string | null = null;
    if (!isAdmin) {
      const first = user.displayName.split(' ')[0] ?? user.displayName;
      teamLabel = `Time ${first} · ${pendingCount} ${pendingCount === 1 ? 'pedido' : 'pedidos'}`;
    }
    return { items, teamLabel, pendingCount };
  }

  async decideDiscount(id: string, input: DecideApprovalRequest, approver: AuthUser, request: Request): Promise<DiscountRequest> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const probe = await tx.discountRequest.findUnique({ where: { id }, select: { orderId: true } });
      if (!probe) throw NOT_FOUND('Pedido de desconto não encontrado.');
      await lockOrder(tx, probe.orderId);
      const current = await tx.discountRequest.findUniqueOrThrow({ where: { id }, include: { order: ORDER_CONTEXT } });
      if (current.requestedById === approver.id) {
        throw new AppException('SELF_APPROVAL_FORBIDDEN', 403, 'Você não pode decidir o próprio pedido.');
      }
      if (!(await this.inScope(approver, current.order, current.requestedById))) {
        throw new AppException('APPROVAL_OUT_OF_SCOPE', 403, 'Este pedido é de outro time.');
      }
      if (current.status !== 'PENDING') throw ALREADY_DECIDED();
      if (current.order.status !== 'OPEN') {
        throw new AppException('ORDER_INVALID_STATE', 409, 'O pedido já não está aberto.');
      }
      const now = new Date();
      await tx.discountRequest.update({
        where: { id },
        data: {
          status: input.approve ? 'APPROVED' : 'REJECTED',
          decidedById: approver.id,
          decidedAt: now,
          decisionNote: input.note ?? null,
        },
      });
      if (input.approve) {
        await tx.order.update({
          where: { id: current.orderId },
          data: {
            discountBps: current.percentBps,
            discountApprovedById: approver.id,
            totalCents: orderTotalCents(
              current.order.subtotalCents,
              current.percentBps,
              current.order.includesPartner,
              current.order.includesSecondSeat,
            ),
          },
        });
      }
      await this.audit.record(
        {
          action: input.approve ? 'discount.approved' : 'discount.rejected',
          outcome: 'SUCCESS',
          actor: this.actor(approver),
          entityType: 'discount_request',
          entityId: id,
          eventId: current.order.eventId,
          metadata: { orderId: current.orderId, percentBps: current.percentBps },
          request,
        },
        tx,
      );
      const row = await tx.discountRequest.findUniqueOrThrow({ where: { id }, include: REQUEST_INCLUDE });
      return { row, order: current.order };
    });
    const view = toDiscountRequest(outcome.row, outcome.order);
    await this.announceDecision(
      'DISCOUNT',
      id,
      outcome.order,
      outcome.row.requestedById,
      input.approve,
      `Seu pedido de desconto foi ${input.approve ? 'aprovado' : 'recusado'}`,
    );
    await this.effects.changed(outcome.order.id);
    return view;
  }

  async decidePayment(id: string, input: DecidePaymentApprovalRequest, approver: AuthUser, request: Request): Promise<PaymentApproval> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const probe = await tx.paymentApproval.findUnique({ where: { id }, select: { orderId: true } });
      if (!probe) throw NOT_FOUND('Aprovação de pagamento não encontrada.');
      await lockOrder(tx, probe.orderId);
      const current = await tx.paymentApproval.findUniqueOrThrow({ where: { id }, include: { order: PAYMENT_ORDER } });
      const order = current.order;
      if (order.sellerId === approver.id) {
        throw new AppException('SELF_APPROVAL_FORBIDDEN', 403, 'Você não pode decidir o pagamento do próprio pedido.');
      }
      const isAdmin = hasAnyRole(approver.roles, ROLE_GROUPS.ADMIN);
      if (!isAdmin && (order.sellerId === null || !(await this.team.isMember(approver.id, order.sellerId, tx)))) {
        throw new AppException('APPROVAL_OUT_OF_SCOPE', 403, 'Este pedido é de outro time.');
      }
      if (current.status !== 'PENDING') throw ALREADY_DECIDED();
      if (order.status !== 'PAYMENT_REVIEW') {
        throw new AppException('ORDER_INVALID_STATE', 409, 'O pedido não está aguardando aprovação de pagamento.');
      }
      const now = new Date();
      const done = await tx.paymentApproval.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          status: input.approve ? 'APPROVED' : 'REJECTED',
          decidedById: approver.id,
          decidedAt: now,
          decisionNote: input.note ?? null,
        },
      });
      if (done.count === 0) throw ALREADY_DECIDED();
      const live = order.payments.filter((payment) => payment.rejectedAt === null);
      if (input.approve) {
        // Venda assinada antes (ex.: devolvida para revisão) volta a CONTRACT_SIGNED.
        await tx.order.update({
          where: { id: order.id },
          data: { status: order.contractSignedAt ? 'CONTRACT_SIGNED' : 'PAID', paidAt: now },
        });
      } else {
        await tx.payment.updateMany({
          where: { orderId: order.id, rejectedAt: null },
          data: { rejectedAt: now, rejectedInApprovalId: id },
        });
        // Entrada recusada: o plano do saldo cai junto com os pagamentos.
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: order.formFilledAt ? 'FORM_FILLED' : 'CLOSED',
            downPaymentCents: null,
            balanceInstallments: null,
            balanceNote: null,
            balancePlanConfirmedAt: null,
          },
        });
      }
      await this.audit.record(
        {
          action: input.approve ? 'payment.approved' : 'payment.rejected',
          outcome: 'SUCCESS',
          actor: this.actor(approver),
          entityType: 'payment_approval',
          entityId: id,
          eventId: order.eventId,
          metadata: { orderId: order.id, paymentCount: live.length, amountCents: current.amountCents },
          request,
        },
        tx,
      );
      const row = await tx.paymentApproval.findUniqueOrThrow({ where: { id }, include: REQUEST_INCLUDE });
      const payments = await tx.payment.findMany({
        where: { orderId: order.id },
        include: { registeredBy: PERSON, reconciledBy: PERSON, receiptFile: { select: { mimeType: true } } },
        orderBy: { createdAt: 'asc' },
      });
      return { row, order, payments };
    });
    await this.effects.changed(outcome.order.id);
    await this.effects.paymentDecided(outcome.order.id, id, input.approve, outcome.row.requestedById, input.note ?? null);
    if (input.approve) {
      await this.effects.salePaid(outcome.order.id);
      // Aplica upgrades de ingresso se houver
      void this.ticketUpgrade.applyUpgradesForOrder(outcome.order.id, approver, request);
    }
    return toPaymentApproval(outcome.row, outcome.order, outcome.payments);
  }

  async decideCancellation(id: string, input: DecideApprovalRequest, approver: AuthUser, request: Request): Promise<CancellationRequest> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const probe = await tx.cancellationRequest.findUnique({ where: { id }, select: { orderId: true } });
      if (!probe) throw NOT_FOUND('Pedido de cancelamento não encontrado.');
      await lockOrder(tx, probe.orderId);
      const current = await tx.cancellationRequest.findUniqueOrThrow({
        where: { id },
        include: { order: { select: { ...ORDER_CONTEXT.select, refundedCents: true, paidAt: true } } },
      });
      if (current.requestedById === approver.id) {
        throw new AppException('SELF_APPROVAL_FORBIDDEN', 403, 'Você não pode decidir o próprio pedido.');
      }
      if (!(await this.inScope(approver, current.order, current.requestedById))) {
        throw new AppException('APPROVAL_OUT_OF_SCOPE', 403, 'Este pedido é de outro time.');
      }
      if (current.status !== 'PENDING') throw ALREADY_DECIDED();
      return this.applyCancellationDecision(tx, current, input.approve, input.note, approver, request);
    });
    const view = toCancellationRequest(outcome.row, outcome.order);
    await this.announceDecision(
      'CANCELLATION',
      id,
      outcome.order,
      outcome.row.requestedById,
      input.approve,
      `Seu pedido de cancelamento foi ${input.approve ? 'aprovado' : 'recusado'}`,
    );
    if (input.approve) {
      await this.notifyCanceled(outcome.order, outcome.row.kind);
      if (outcome.affectsGoal) this.effects.goalChanged(outcome.order.eventId);
    }
    await this.effects.changed(outcome.order.id);
    if (outcome.sentApprovalId) await this.effects.paymentReviewRequested(outcome.order.id, outcome.sentApprovalId);
    return view;
  }

  /** Aplica a decisão de um pedido de cancelamento PENDENTE (dentro da transação, com o pedido travado). */
  private async applyCancellationDecision(
    tx: Prisma.TransactionClient,
    current: Prisma.CancellationRequestGetPayload<{
      include: { order: { select: typeof ORDER_CONTEXT.select & { refundedCents: true; paidAt: true } } };
    }>,
    approve: boolean,
    note: string | null | undefined,
    approver: AuthUser,
    request: Request,
  ) {
    const order = current.order;
    if (approve && (order.status === 'OPEN' || order.status === 'CANCELED')) {
      throw new AppException('ORDER_INVALID_STATE', 409, 'Este pedido não pode mais ser cancelado.');
    }
    const now = new Date();
    let affectsGoal = false;
    let sentApprovalId: string | null = null;
    if (approve) {
      const paidStatus = order.status === 'PAID' || order.status === 'CONTRACT_SIGNED';
      if (current.kind === 'PARTIAL') {
        const refund = current.refundCents ?? 0;
        if (refund > order.totalCents - order.refundedCents) {
          throw new AppException('VALIDATION_ERROR', 422, 'O estorno passa do valor do pedido.');
        }
        const updated = await tx.order.update({
          where: { id: order.id },
          data: { refundedCents: { increment: refund } },
          select: { refundedCents: true },
        });
        // Estorno parcial pode quitar o saldo: Σ pagamentos >= total − estornos vira PAGO.
        // Agora quitado: vai para a aprovação do pagamento (não entra na meta antes dela).
        if (order.status === 'CLOSED' || order.status === 'FORM_FILLED') {
          const paid = await tx.payment.aggregate({ where: { orderId: order.id, rejectedAt: null }, _sum: { amountCents: true } });
          const paidSum = paid._sum.amountCents ?? 0;
          if (paidSum > 0 && paidSum >= order.totalCents - updated.refundedCents) {
            const last = await tx.payment.findFirst({
              where: { orderId: order.id, rejectedAt: null },
              orderBy: { createdAt: 'desc' },
              select: { registeredById: true },
            });
            await tx.order.update({ where: { id: order.id }, data: { status: 'PAYMENT_REVIEW' } });
            const created = await tx.paymentApproval.create({
              data: { orderId: order.id, requestedById: last?.registeredById ?? approver.id, amountCents: paidSum },
              select: { id: true },
            });
            sentApprovalId = created.id;
          }
        }
      } else {
        await tx.order.update({
          where: { id: order.id },
          data: { status: 'CANCELED', canceledAt: now, cancelReason: current.reason },
        });
        // Aprovação de pagamento pendente deixa de fazer sentido.
        await tx.paymentApproval.updateMany({
          where: { orderId: order.id, status: 'PENDING' },
          data: { status: 'WITHDRAWN', decidedAt: now },
        });
      }
      affectsGoal = paidStatus;
    }
    await tx.cancellationRequest.update({
      where: { id: current.id },
      data: {
        status: approve ? 'APPROVED' : 'REJECTED',
        decidedById: approver.id,
        decidedAt: now,
        decisionNote: note ?? null,
      },
    });
    await this.audit.record(
      {
        action: approve ? 'cancellation.approved' : 'cancellation.rejected',
        outcome: 'SUCCESS',
        actor: this.actor(approver),
        entityType: 'cancellation_request',
        entityId: current.id,
        eventId: order.eventId,
        metadata: { orderId: order.id, kind: current.kind, refundCents: current.refundCents },
        request,
      },
      tx,
    );
    const row = await tx.cancellationRequest.findUniqueOrThrow({ where: { id: current.id }, include: REQUEST_INCLUDE });
    return { row, order, affectsGoal, sentApprovalId };
  }

  private async announceDecision(
    kind: 'DISCOUNT' | 'CANCELLATION',
    id: string,
    order: { id: string; eventId: string; number: number },
    requesterId: string,
    approved: boolean,
    text: string,
  ): Promise<void> {
    try {
      this.realtime.publish('aprovacao:decidida', { kind, id, orderId: order.id, approved, text }, { userIds: [requesterId] });
      await this.notifications.notify({
        eventId: order.eventId,
        kind: 'APPROVAL_DECIDED',
        body: text,
        targetUserIds: [requesterId],
        metadata: { orderId: order.id, approvalId: id, approvalKind: kind },
        url: `/pedidos/${order.id}`,
      });
    } catch {
      // A entrega nunca desfaz a decisão.
    }
  }

  /** "Pedido {numero} cancelado. A meta foi atualizada." para vendedor, caixa e admin. */
  private async notifyCanceled(order: { id: string; eventId: string; number: number; sellerId: string | null; createdById: string }, kind: string): Promise<void> {
    if (kind === 'PARTIAL') return;
    try {
      await this.notifications.notify({
        eventId: order.eventId,
        kind: 'ORDER_CANCELED',
        body: `Pedido ${order.number} cancelado. A meta foi atualizada.`,
        audienceRoles: ['CASHIER', 'ADMIN'],
        targetUserIds: [order.sellerId, order.createdById].filter((id): id is string => id !== null),
        metadata: { orderId: order.id },
        url: `/pedidos/${order.id}`,
      });
    } catch {
      // idem
    }
  }

  // ── Comprovante do estorno ────────────────────────────────────────────────

  async attachRefundReceipt(id: string, fileId: string, user: AuthUser, request: Request): Promise<CancellationRequest> {
    const { row, order } = await this.prisma.$transaction(async (tx) => {
      const probe = await tx.cancellationRequest.findUnique({ where: { id }, select: { orderId: true } });
      if (!probe) throw NOT_FOUND('Pedido de cancelamento não encontrado.');
      await lockOrder(tx, probe.orderId);
      const current = await tx.cancellationRequest.findUniqueOrThrow({ where: { id }, include: { order: ORDER_CONTEXT } });
      if (current.status !== 'APPROVED') {
        throw new AppException('ORDER_INVALID_STATE', 409, 'O comprovante só pode ser anexado a um cancelamento aprovado.');
      }
      if (current.refundReceiptFileId) {
        throw new AppException('CONFLICT', 409, 'Este cancelamento já tem comprovante de estorno.');
      }
      await this.files.assertUsableReceipt(fileId, user.id, tx, 'REFUND_RECEIPT');
      await tx.cancellationRequest.update({ where: { id }, data: { refundReceiptFileId: fileId } });
      await this.audit.record(
        {
          action: 'cancellation.refund_receipt_attached',
          outcome: 'SUCCESS',
          actor: this.actor(user),
          entityType: 'cancellation_request',
          entityId: id,
          eventId: current.order.eventId,
          metadata: { orderId: current.orderId },
          request,
        },
        tx,
      );
      const row = await tx.cancellationRequest.findUniqueOrThrow({ where: { id }, include: REQUEST_INCLUDE });
      return { row, order: current.order };
    });
    await this.effects.changed(order.id);
    return toCancellationRequest(row, order);
  }
}
