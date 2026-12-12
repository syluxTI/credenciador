import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  isValidDocument,
  normalizeDocument,
  resolvePeriodRange,
  type BalancePlanInput,
  type ListPaymentsQuery,
  type OrderDetail,
  type OrderStatus,
  type Payment,
  type PaymentDuplicateMatch,
  type PaymentListResponse,
  type ReconcilePaymentRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { OrderAccessPolicy } from '../../core/access/order-access.policy.js';
import { displayName } from '../../core/customer-view.js';
import { Prisma } from '../../generated/prisma/client.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from '../events/events.service.js';
import { FilesService } from '../files/files.service.js';
import { OrderEventsService } from '../orders/order-events.service.js';
import { TicketUpgradeService } from '../tickets/ticket-upgrade.service.js';
import { lockOrder, rangeToInstants } from '../orders/order-support.js';
import { OrderViewService, toPayment } from '../orders/order-view.service.js';
import type { RegisterPaymentBody } from './dto.js';

export interface RegisterPaymentResult {
  payment: Payment;
  order: { id: string; number: number; status: OrderStatus; totalCents: number; paidCents: number; sentToReview: boolean; downPayment: boolean };
  replayed: boolean;
}

const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
const PERSON = { select: { id: true, displayName: true } } as const;
const PAYMENT_INCLUDE = { registeredBy: PERSON, reconciledBy: PERSON, receiptFile: { select: { mimeType: true } } } as const;

/** Sinal interno: o clientRequestId já foi processado (aborta a transação sem efeitos). */
class ReplaySignal extends Error {}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Pagamentos e comprovantes (F10): comprovante obrigatório, idempotência, alerta de duplicidade e conferência. */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly files: FilesService,
    private readonly policy: OrderAccessPolicy,
    private readonly effects: OrderEventsService,
    private readonly audit: AuditService,
    private readonly ticketUpgrade: TicketUpgradeService,
    private readonly view: OrderViewService,
  ) {}

  /**
   * Quitou (ou foi a ENTRADA): sem aprovação para LÍDER ou CAIXA que não é o vendedor (PAID na hora); senão
   * PAYMENT_REVIEW com a aprovação pendente (amountCents = pago). Grava o plano do saldo quando houver.
   */
  private async settleOrder(
    tx: DbClient,
    order: { id: string; sellerId: string | null; contractSignedAt: Date | null; status: OrderStatus },
    user: AuthUser,
    paidAfter: number,
    plan: BalancePlanInput | null,
  ): Promise<{ cashierDirect: boolean; sentToReview: boolean; approvalId: string | null; status: OrderStatus }> {
    const cashierDirect = user.roles.includes('LEADER') || (user.roles.includes('CASHIER') && order.sellerId !== user.id);
    const planData = plan
      ? {
          downPaymentCents: paidAfter,
          balanceInstallments: plan.balanceInstallments,
          balanceNote: plan.balanceNote ?? null,
          balancePlanConfirmedAt: new Date(),
        }
      : {};
    if (cashierDirect) {
      const status = order.contractSignedAt ? ('CONTRACT_SIGNED' as const) : ('PAID' as const);
      await tx.order.update({ where: { id: order.id }, data: { status, paidAt: new Date(), ...planData } });
      return { cashierDirect: true, sentToReview: false, approvalId: null, status };
    }
    // Vai para a aprovação do líder/admin. Só ao aprovar vira PAID e entra na meta.
    await tx.order.update({ where: { id: order.id }, data: { status: 'PAYMENT_REVIEW', ...planData } });
    const approval = await tx.paymentApproval.create({
      data: { orderId: order.id, requestedById: user.id, amountCents: paidAfter },
      select: { id: true },
    });
    return { cashierDirect: false, sentToReview: true, approvalId: approval.id, status: 'PAYMENT_REVIEW' };
  }

  /** Efeitos depois do commit de uma transição para pago/aprovação. */
  private async afterSettle(
    orderId: string,
    outcome: { approvalId: string | null; cashierDirect: boolean },
    user: AuthUser,
    request: Request,
  ): Promise<void> {
    await this.effects.changed(orderId);
    if (outcome.approvalId) await this.effects.paymentReviewRequested(orderId, outcome.approvalId);
    // Pago direto (caixa/líder): mesmos efeitos da aprovação (venda:paga, meta, marco, aviso SALE e upgrade de ingresso).
    if (outcome.cashierDirect) {
      await this.effects.salePaid(orderId);
      await this.ticketUpgrade.applyUpgradesForOrder(orderId, user, request);
    }
  }

  async register(orderId: string, input: RegisterPaymentBody, user: AuthUser, request: Request): Promise<RegisterPaymentResult> {
    if (!input.receiptFileId) {
      throw new AppException('RECEIPT_REQUIRED', 422, 'Anexe o comprovante para registrar o pagamento.');
    }
    const receiptFileId = input.receiptFileId;
    let payerDocument: string | null = null;
    if (input.payerDocument) {
      payerDocument = normalizeDocument(input.payerDocument);
      if (!isValidDocument(payerDocument)) {
        throw new AppException('VALIDATION_ERROR', 422, 'CPF ou CNPJ do pagador inválido.', {
          details: [{ path: 'payerDocument', message: 'CPF ou CNPJ inválido' }],
        });
      }
    }

    const visible = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, sellerId: true, createdById: true },
    });
    if (!visible || !(await this.policy.canView(user, visible))) throw new AppException('NOT_FOUND', 404, 'Pedido não encontrado.');

    const replay = await this.findReplay(orderId, user.id, input.clientRequestId);
    if (replay) return replay;

    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        await lockOrder(tx, orderId);
        // Reenvio simultâneo (fila offline): quem esperou a trava já encontra o pagamento gravado.
        const already = await tx.payment.count({
          where: { registeredById: user.id, clientRequestId: input.clientRequestId },
        });
        if (already > 0) throw new ReplaySignal();
        const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
        // Parcelas do saldo: pedido pago com plano de entrada aceita pagamentos enquanto houver saldo.
        const installment =
          (order.status === 'PAID' || order.status === 'CONTRACT_SIGNED') && order.balancePlanConfirmedAt !== null;
        if (order.status !== 'CLOSED' && order.status !== 'FORM_FILLED' && !installment) {
          throw new AppException('ORDER_INVALID_STATE', 409, 'Este pedido não aceita pagamento no status atual.');
        }
        if (installment && input.downPayment) {
          throw new AppException('VALIDATION_ERROR', 422, 'Este pedido já tem entrada confirmada.');
        }
        await this.files.assertUsableReceipt(receiptFileId, user.id, tx);
        const paidSum = await tx.payment.aggregate({ where: { orderId, rejectedAt: null }, _sum: { amountCents: true } });
        const paidBefore = paidSum._sum.amountCents ?? 0;
        const balance = order.totalCents - order.refundedCents - paidBefore;
        if (input.amountCents > balance) {
          throw new AppException('VALIDATION_ERROR', 422, 'O valor passa do saldo do pedido.', {
            details: [{ path: 'amountCents', message: 'O valor passa do saldo do pedido' }],
          });
        }
        if (input.downPayment && input.amountCents + paidBefore >= order.totalCents - order.refundedCents) {
          throw new AppException('VALIDATION_ERROR', 422, 'Este valor quita o pedido; não é entrada.', {
            details: [{ path: 'downPayment', message: 'Este valor quita o pedido; não é entrada' }],
          });
        }
        const matches = await this.findDuplicates(tx, orderId, receiptFileId, input, new Date());
        if (matches.length > 0 && input.confirmDuplicate !== true) {
          throw new AppException('PAYMENT_POSSIBLE_DUPLICATE', 409, 'Este pagamento parece repetido. Confira antes de registrar.', {
            meta: { matches },
          });
        }
        const created = await tx.payment.create({
          data: {
            orderId,
            method: input.method,
            amountCents: input.amountCents,
            installments: input.installments,
            acquirer: input.acquirer ?? null,
            transactionId: input.transactionId ?? null,
            payerName: input.payerName ?? null,
            payerDocument,
            receiptFileId,
            registeredById: user.id,
            clientRequestId: input.clientRequestId,
            duplicateConfirmed: matches.length > 0,
          },
          include: PAYMENT_INCLUDE,
        });
        const paidAfter = paidBefore + input.amountCents;
        const settled = paidAfter >= order.totalCents - order.refundedCents;
        const isDown = input.downPayment !== undefined;
        // Parcela do saldo (pedido já pago): só abate o saldo, sem aprovação nem efeitos de venda.
        const settle =
          !installment && (settled || isDown)
            ? await this.settleOrder(tx, order, user, paidAfter, input.downPayment ?? null)
            : null;
        const sentToReview = settle?.sentToReview ?? false;
        const cashierDirect = settle?.cashierDirect ?? false;
        const approvalId = settle?.approvalId ?? null;
        const actor = { userId: user.id, roles: user.roles, label: user.name };
        await this.audit.record(
          {
            action: 'payment.registered',
            outcome: 'SUCCESS',
            actor,
            entityType: 'payment',
            entityId: created.id,
            eventId: order.eventId,
            metadata: {
              orderId,
              method: input.method,
              amountCents: input.amountCents,
              sentToReview,
              cashierDirect,
              downPayment: isDown,
              installment,
            },
            request,
          },
          tx,
        );
        if (matches.length > 0) {
          await this.audit.record(
            {
              action: 'payment.duplicate_confirmed',
              outcome: 'SUCCESS',
              actor,
              entityType: 'payment',
              entityId: created.id,
              eventId: order.eventId,
              metadata: { orderId, reasons: matches.map((match) => match.reason) },
              request,
            },
            tx,
          );
        }
        return {
          payment: toPayment(created),
          order: {
            id: orderId,
            number: order.number,
            status: settle?.status ?? order.status,
            totalCents: order.totalCents,
            paidCents: paidAfter,
            sentToReview,
            downPayment: isDown,
          },
          approvalId,
          cashierDirect,
        };
      });
      await this.afterSettle(orderId, outcome, user, request);
      return { payment: outcome.payment, order: outcome.order, replayed: false };
    } catch (error) {
      if (error instanceof ReplaySignal) {
        const again = await this.findReplay(orderId, user.id, input.clientRequestId);
        if (again) return again;
      }
      if (isUniqueViolation(error)) {
        // Corrida do mesmo clientRequestId (fila offline): devolve o que já foi gravado.
        const again = await this.findReplay(orderId, user.id, input.clientRequestId);
        if (again) return again;
        throw new AppException('RECEIPT_INVALID', 422, 'O comprovante é inválido ou já foi usado. Envie o arquivo de novo.');
      }
      throw error;
    }
  }

  /** Confirma que o já pago é a ENTRADA e o restante será parcelado (mesma transição de "quitou"). */
  async confirmDownPayment(orderId: string, input: BalancePlanInput, user: AuthUser, request: Request): Promise<OrderDetail> {
    const visible = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, sellerId: true, createdById: true },
    });
    if (!visible || !(await this.policy.canView(user, visible))) throw new AppException('NOT_FOUND', 404, 'Pedido não encontrado.');
    const outcome = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      if (order.status !== 'CLOSED' && order.status !== 'FORM_FILLED') {
        throw new AppException('ORDER_INVALID_STATE', 409, 'A entrada só pode ser confirmada em pedido aguardando pagamento.');
      }
      const paidSum = await tx.payment.aggregate({ where: { orderId, rejectedAt: null }, _sum: { amountCents: true } });
      const paid = paidSum._sum.amountCents ?? 0;
      if (paid <= 0 || paid >= order.totalCents - order.refundedCents) {
        throw new AppException('ORDER_INVALID_STATE', 409, 'Não há pagamento parcial para confirmar como entrada.');
      }
      const settle = await this.settleOrder(tx, order, user, paid, input);
      await this.audit.record(
        {
          action: 'order.down_payment_confirmed',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          metadata: { downPaymentCents: paid, balanceInstallments: input.balanceInstallments, sentToReview: settle.sentToReview, cashierDirect: settle.cashierDirect },
          request,
        },
        tx,
      );
      return settle;
    });
    await this.afterSettle(orderId, outcome, user, request);
    return this.view.detailFor(orderId, user);
  }

  private async findReplay(orderId: string, userId: string, clientRequestId: string): Promise<RegisterPaymentResult | null> {
    const existing = await this.prisma.payment.findUnique({
      where: { registeredById_clientRequestId: { registeredById: userId, clientRequestId } },
      include: PAYMENT_INCLUDE,
    });
    if (!existing) return null;
    if (existing.orderId !== orderId) {
      throw new AppException('CONFLICT', 409, 'Este identificador de requisição já foi usado em outro pedido.');
    }
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { id: true, number: true, status: true, totalCents: true, balancePlanConfirmedAt: true, payments: { where: { rejectedAt: null }, select: { amountCents: true } } },
    });
    return {
      payment: toPayment(existing),
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        totalCents: order.totalCents,
        paidCents: order.payments.reduce((sum, payment) => sum + payment.amountCents, 0),
        sentToReview: false,
        downPayment: order.balancePlanConfirmedAt !== null && existing.createdAt <= order.balancePlanConfirmedAt,
      },
      replayed: true,
    };
  }

  /** Mesmo ID de transação, mesmo arquivo (sha256) ou mesmo valor e forma em ±10 min em outro pedido. */
  private async findDuplicates(
    tx: DbClient,
    orderId: string,
    receiptFileId: string,
    input: RegisterPaymentBody,
    now: Date,
  ): Promise<PaymentDuplicateMatch[]> {
    const file = await tx.storedFile.findUnique({ where: { id: receiptFileId }, select: { sha256: true } });
    const or: Prisma.PaymentWhereInput[] = [
      {
        method: input.method,
        amountCents: input.amountCents,
        orderId: { not: orderId },
        createdAt: { gte: new Date(now.getTime() - DUPLICATE_WINDOW_MS), lte: new Date(now.getTime() + DUPLICATE_WINDOW_MS) },
      },
    ];
    if (input.transactionId) or.push({ transactionId: { equals: input.transactionId, mode: 'insensitive' } });
    if (file) or.push({ receiptFile: { sha256: file.sha256 } });
    const rows = await tx.payment.findMany({
      where: { OR: or, rejectedAt: null },
      include: { order: { select: { number: true } }, registeredBy: PERSON, receiptFile: { select: { sha256: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    return rows.map((row) => {
      const reason: PaymentDuplicateMatch['reason'] =
        input.transactionId && row.transactionId?.toLowerCase() === input.transactionId.toLowerCase()
          ? 'TRANSACTION_ID'
          : file && row.receiptFile.sha256 === file.sha256
            ? 'RECEIPT'
            : 'AMOUNT_AND_TIME';
      return {
        paymentId: row.id,
        orderNumber: row.order.number,
        reason,
        amountCents: row.amountCents,
        method: row.method,
        registeredByDisplayName: row.registeredBy.displayName,
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  // ── Conferência (caixa e admin) ───────────────────────────────────────────

  async list(query: ListPaymentsQuery): Promise<PaymentListResponse> {
    const event = await this.events.resolve();
    const and: Prisma.PaymentWhereInput[] = [{ order: { eventId: event.id } }];
    if (query.reconciliation) and.push({ reconciliation: query.reconciliation });
    if (query.method) and.push({ method: query.method });
    if (query.period !== 'ALL') {
      const days = event.days.map((day) => day.toISOString().slice(0, 10));
      const windowEnd = event.goalWindowEnd ? event.goalWindowEnd.toISOString().slice(0, 10) : null;
      and.push({ createdAt: rangeToInstants(resolvePeriodRange(query.period, days, windowEnd), event.timezone) });
    }
    if (query.search) {
      const term = query.search.trim();
      const digits = term.replace(/\D/g, '');
      const or: Prisma.PaymentWhereInput[] = [
        { transactionId: { contains: term, mode: 'insensitive' } },
        { order: { customer: { nameSearch: { contains: term.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '') } } } },
      ];
      if (digits.length > 0 && digits.length <= 9 && digits === term.replace(/[#\s]/g, '')) or.push({ order: { number: Number(digits) } });
      and.push({ OR: or });
    }
    const where: Prisma.PaymentWhereInput = { AND: and };
    const [rows, total, sums, grouped] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        include: {
          ...PAYMENT_INCLUDE,
          order: {
            select: {
              id: true,
              number: true,
              status: true,
              totalCents: true,
              customer: { select: { name: true } },
              seller: { select: { displayName: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.payment.count({ where }),
      this.prisma.payment.aggregate({ where: { AND: [where, { rejectedAt: null }] }, _sum: { amountCents: true } }),
      this.prisma.payment.groupBy({ by: ['reconciliation'], where, _count: { _all: true } }),
    ]);
    const countOf = (status: string): number => grouped.find((row) => row.reconciliation === status)?._count._all ?? 0;
    return {
      ...buildPaginated(
        rows.map((row) => ({
          ...toPayment(row),
          order: {
            id: row.order.id,
            number: row.order.number,
            status: row.order.status,
            customerName: displayName(row.order.customer),
            sellerDisplayName: row.order.seller?.displayName ?? null,
            totalCents: row.order.totalCents,
          },
        })),
        total,
        query.page,
        query.pageSize,
      ),
      totals: {
        amountCents: sums._sum.amountCents ?? 0,
        registeredCount: countOf('REGISTERED'),
        checkedCount: countOf('CHECKED'),
        divergentCount: countOf('DIVERGENT'),
        ...(await this.balanceReceivable(event.id)),
      },
    };
  }

  /** Saldo a receber das vendas com ENTRADA confirmadas (parcelas fora do caixa): total − estornos − pagos. */
  private async balanceReceivable(eventId: string): Promise<{ balanceReceivableCents: number; balanceReceivableOrders: number }> {
    const rows = await this.prisma.$queryRaw<{ cents: bigint | null; orders: bigint }[]>(Prisma.sql`
      SELECT COALESCE(SUM(GREATEST(o.total_cents - o.refunded_cents - COALESCE(p.paid, 0), 0)), 0)::bigint AS cents,
             COUNT(*) FILTER (WHERE o.total_cents - o.refunded_cents - COALESCE(p.paid, 0) > 0)::bigint AS orders
        FROM orders o
        LEFT JOIN (SELECT order_id, SUM(amount_cents) AS paid FROM payments WHERE rejected_at IS NULL GROUP BY order_id) p
          ON p.order_id = o.id
       WHERE o.event_id = ${eventId}::uuid
         AND o.balance_installments IS NOT NULL
         AND o.status IN ('PAID', 'CONTRACT_SIGNED')`);
    return { balanceReceivableCents: Number(rows[0]?.cents ?? 0), balanceReceivableOrders: Number(rows[0]?.orders ?? 0) };
  }

  async reconcile(paymentId: string, input: ReconcilePaymentRequest, admin: AuthUser, request: Request): Promise<Payment> {
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: { select: { eventId: true } } } });
      if (!current) throw new AppException('NOT_FOUND', 404, 'Pagamento não encontrado.');
      const row = await tx.payment.update({
        where: { id: paymentId },
        data: {
          reconciliation: input.status,
          reconciledById: admin.id,
          reconciledAt: new Date(),
          reconciliationNote: input.note ?? null,
        },
        include: PAYMENT_INCLUDE,
      });
      await this.audit.record(
        {
          action: 'payment.reconciled',
          outcome: 'SUCCESS',
          actor: { userId: admin.id, roles: admin.roles, label: admin.name },
          entityType: 'payment',
          entityId: paymentId,
          eventId: current.order.eventId,
          metadata: { from: current.reconciliation, to: input.status, orderId: current.orderId },
          request,
        },
        tx,
      );
      return row;
    });
    return toPayment(updated);
  }
}
