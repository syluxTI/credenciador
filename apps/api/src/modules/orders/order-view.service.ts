import { productLogoUrl } from '../files/product-logo-url.js';
import { Injectable } from '@nestjs/common';
import {
  orderTotalCents,
  fileUrl,
  hasAnyRole,
  maskDocument,
  ROLE_GROUPS,
  ticketTierFromCategory,
  type CancellationRequest,
  type DiscountRequest,
  type OrderDetail,
  type OrderListItem,
  type OrderPartner,
  type OrderPermissions,
  type Payment,
  type PaymentApproval,
} from '@credenciador/shared';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { OrderAccessPolicy } from '../../core/access/order-access.policy.js';
import { TeamScope } from '../../core/access/team-scope.service.js';
import { displayName } from '../../core/customer-view.js';
import { OrderFormTokenService } from '../../core/order-form-token/order-form-token.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { itemsLabel } from './order-support.js';

const PERSON = { select: { id: true, displayName: true } } as const;

/** Tudo que o detalhe do pedido precisa. */
export const ORDER_INCLUDE = {
  customer: {
    include: {
      tickets: {
        where: { status: { not: 'REVOKED' } },
        include: { category: true },
        orderBy: { createdAt: 'asc' },
        take: 5,
      },
    },
  },
  seller: PERSON,
  createdBy: PERSON,
  discountApprovedBy: PERSON,
  items: {
    include: { product: { select: { id: true, name: true, logoKey: true, logoFileId: true, logoLightFileId: true, secondSeatEnabled: true } } },
    orderBy: { createdAt: 'asc' },
  },
  payments: {
    include: { registeredBy: PERSON, reconciledBy: PERSON, receiptFile: { select: { mimeType: true } } },
    orderBy: { createdAt: 'asc' },
  },
  discountRequests: { include: { requestedBy: PERSON, decidedBy: PERSON }, orderBy: { createdAt: 'asc' } },
  cancellations: { include: { requestedBy: PERSON, decidedBy: PERSON }, orderBy: { createdAt: 'asc' } },
  paymentApprovals: { include: { requestedBy: PERSON, decidedBy: PERSON }, orderBy: { createdAt: 'asc' } },
  partner: true,
} satisfies Prisma.OrderInclude;

export type OrderRow = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;
type PaymentRow = OrderRow['payments'][number];
type DiscountRow = OrderRow['discountRequests'][number];
type CancellationRow = OrderRow['cancellations'][number];
type PaymentApprovalRow = OrderRow['paymentApprovals'][number];

export function toPayment(row: PaymentRow): Payment {
  return {
    id: row.id,
    orderId: row.orderId,
    method: row.method,
    amountCents: row.amountCents,
    installments: row.installments,
    acquirer: row.acquirer,
    transactionId: row.transactionId,
    payerName: row.payerName,
    payerDocumentMasked: row.payerDocument ? maskDocument(row.payerDocument) : null,
    receiptUrl: fileUrl(row.receiptFileId),
    receiptMimeType: row.receiptFile.mimeType,
    registeredBy: row.registeredBy,
    duplicateConfirmed: row.duplicateConfirmed,
    reconciliation: row.reconciliation,
    reconciledBy: row.reconciledBy,
    reconciledAt: row.reconciledAt ? row.reconciledAt.toISOString() : null,
    reconciliationNote: row.reconciliationNote,
    rejectedAt: row.rejectedAt ? row.rejectedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Aprovação de pagamento. Pendente/aprovada: os pagamentos não recusados do pedido; recusada: os que ESTA aprovação
 * recusou (`payments` = todos os pagamentos do pedido).
 */
export function toPaymentApproval(
  row: PaymentApprovalRow,
  order: {
    number: number;
    totalCents: number;
    refundedCents: number;
    balanceInstallments: number | null;
    balanceNote: string | null;
    balancePlanConfirmedAt: Date | null;
  },
  payments: readonly PaymentRow[],
): PaymentApproval {
  const paid = payments.reduce((sum, payment) => (payment.rejectedAt ? sum : sum + payment.amountCents), 0);
  // Recusada: o plano foi apagado junto com os pagamentos.
  const hasPlan = row.status !== 'REJECTED' && order.balancePlanConfirmedAt !== null && order.balanceInstallments !== null;
  const own = row.status === 'REJECTED' ? payments.filter((payment) => payment.rejectedInApprovalId === row.id) : payments.filter((payment) => payment.rejectedAt === null);
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: order.number,
    status: row.status,
    amountCents: row.amountCents,
    payments: own.map(toPayment),
    requestedBy: row.requestedBy,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decisionNote: row.decisionNote,
    downPayment: hasPlan
      ? {
          totalCents: order.totalCents - order.refundedCents,
          balanceCents: Math.max(0, order.totalCents - order.refundedCents - paid),
          balanceInstallments: order.balanceInstallments ?? 0,
          balanceNote: order.balanceNote,
        }
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toDiscountRequest(
  row: DiscountRow,
  order: { number: number; subtotalCents: number; includesPartner?: boolean; includesSecondSeat?: boolean },
): DiscountRequest {
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: order.number,
    percentBps: row.percentBps,
    reason: row.reason,
    status: row.status,
    fromCents: orderTotalCents(order.subtotalCents, 0, order.includesPartner ?? false, order.includesSecondSeat ?? false),
    toCents: orderTotalCents(order.subtotalCents, row.percentBps, order.includesPartner ?? false, order.includesSecondSeat ?? false),
    requestedBy: row.requestedBy,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decisionNote: row.decisionNote,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toCancellationRequest(row: CancellationRow, order: { number: number }): CancellationRequest {
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: order.number,
    kind: row.kind,
    reason: row.reason,
    refundCents: row.refundCents,
    status: row.status,
    requestedBy: row.requestedBy,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decisionNote: row.decisionNote,
    refundReceiptUrl: row.refundReceiptFileId ? fileUrl(row.refundReceiptFileId) : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** O formulário ainda tem o que receber: não enviado, ou pedido com sócio sem os dados do sócio. */
export function isFormPending(row: { formFilledAt: Date | null; includesPartner: boolean; partner: unknown | null }): boolean {
  return row.formFilledAt === null || (row.includesPartner && row.partner === null);
}

export function toOrderPartner(row: OrderRow['partner']): OrderPartner | null {
  if (!row) return null;
  return {
    fullName: row.fullName,
    documentMasked: maskDocument(row.document),
    jobTitle: row.jobTitle,
    email: row.email,
    phone: row.phone,
    customerId: row.customerId,
  };
}

export function secondSeatAvailable(row: { items: readonly { product: { secondSeatEnabled: boolean } }[] }): boolean {
  return row.items.some((item) => item.product.secondSeatEnabled);
}

export function paidCentsOf(row: { payments: readonly { amountCents: number; rejectedAt: Date | null }[] }): number {
  return row.payments.reduce((sum, payment) => (payment.rejectedAt ? sum : sum + payment.amountCents), 0);
}

/** Montagem das respostas de pedido (lista e detalhe) e das permissões por pedido. */
@Injectable()
export class OrderViewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: OrderAccessPolicy,
    private readonly team: TeamScope,
    private readonly formToken: OrderFormTokenService,
  ) {}

  async load(orderId: string, tx: DbClient = this.prisma): Promise<OrderRow> {
    const row = await tx.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE });
    if (!row) throw new AppException('NOT_FOUND', 404, 'Pedido não encontrado.');
    return row;
  }

  /** Pedido visível para a pessoa (404 sem revelar existência). */
  async loadVisible(orderId: string, user: AuthUser, tx: DbClient = this.prisma): Promise<OrderRow> {
    const row = await this.load(orderId, tx);
    if (!(await this.policy.canView(user, row, tx))) throw new AppException('NOT_FOUND', 404, 'Pedido não encontrado.');
    return row;
  }

  /** Filtro Prisma do escopo de visualização do perfil (ADMIN/CASHIER: todos). */
  async visibilityWhere(user: AuthUser): Promise<Prisma.OrderWhereInput> {
    if (hasAnyRole(user.roles, ['ADMIN', 'CASHIER'])) return {};
    const ids = hasAnyRole(user.roles, ['LEADER']) ? await this.team.memberIdsWithLeader(user.id) : [user.id];
    return { OR: [{ sellerId: { in: ids } }, { createdById: { in: ids } }] };
  }

  listItem(row: OrderRow): OrderListItem {
    const ticket =
      row.customer.tickets.find((candidate) => candidate.eventId === row.eventId) ?? row.customer.tickets[0] ?? null;
    const categoryName = ticket?.category?.name ?? null;
    const name = displayName(row.customer);
    const products = [...new Map(row.items.map((item) => [item.product.id, item.product])).values()];
    return {
      id: row.id,
      number: row.number,
      status: row.status,
      channel: row.channel,
      customer: {
        id: row.customer.id,
        name,
        firstName: name.split(' ')[0] ?? name,
        company: row.customer.company,
        category: categoryName,
        tier: ticketTierFromCategory(categoryName),
        phone: row.customer.phone,
      },
      seller: row.seller,
      itemsLabel: itemsLabel(row.items),
      products: products.map((product) => ({
        id: product.id,
        name: product.name,
        logoKey: product.logoKey as OrderListItem['products'][number]['logoKey'],
        logoUrl: product.logoFileId ? productLogoUrl(product.logoFileId) : null,
        logoLightUrl: product.logoLightFileId ? productLogoUrl(product.logoLightFileId) : null,
      })),
      totalCents: row.totalCents,
      paidCents: paidCentsOf(row),
      createdAt: row.createdAt.toISOString(),
      closedAt: row.closedAt ? row.closedAt.toISOString() : null,
      formFilledAt: row.formFilledAt ? row.formFilledAt.toISOString() : null,
      paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      includesPartner: row.includesPartner,
      includesSecondSeat: row.includesSecondSeat,
    };
  }

  async permissions(row: OrderRow, user: AuthUser): Promise<OrderPermissions> {
    const [canView, canManage] = await Promise.all([this.policy.canView(user, row), this.policy.canManage(user, row)]);
    const isAdmin = hasAnyRole(user.roles, ROLE_GROUPS.ADMIN);
    const isSales = hasAnyRole(user.roles, ROLE_GROUPS.SALES);
    const isDesk = hasAnyRole(user.roles, ROLE_GROUPS.CLIENT_DESK);
    const open = row.status === 'OPEN';
    const claimed = row.status !== 'OPEN' && row.status !== 'CANCELED';
    const pendingDiscount = row.discountRequests.some((request) => request.status === 'PENDING');
    const pendingCancellation = row.cancellations.some((request) => request.status === 'PENDING');
    const isOwner = row.sellerId === user.id || row.createdById === user.id;
    const reviewing = row.status === 'PAYMENT_REVIEW' && row.paymentApprovals.some((approval) => approval.status === 'PENDING');
    const beforePayment = row.status === 'OPEN' || row.status === 'CLOSED' || row.status === 'FORM_FILLED';
    const paidNow = paidCentsOf(row);
    const hasBalance = row.totalCents - row.refundedCents - paidNow > 0;
    const hasPlan = row.balancePlanConfirmedAt !== null;
    const canEditSurcharges = beforePayment && row.payments.length === 0 && canView && isSales && (isAdmin || canManage);
    return {
      canEditItems: open && canManage && isSales,
      canRequestDiscount: open && !pendingDiscount && isDesk && (canManage || hasAnyRole(user.roles, ['CASHIER'])),
      canClose: open && canManage && isSales && (row.createdById === user.id || isAdmin),
      canDiscard: open && (isOwner || isAdmin),
      canDecidePayment: reviewing && (await this.canDecidePayment(user, row.sellerId)),
      canRegisterPayment:
        ((row.status === 'CLOSED' || row.status === 'FORM_FILLED') ||
          ((row.status === 'PAID' || row.status === 'CONTRACT_SIGNED') && hasPlan && hasBalance)) &&
        canView &&
        isDesk,
      canConfirmDownPayment:
        (row.status === 'CLOSED' || row.status === 'FORM_FILLED') && paidNow > 0 && hasBalance && canView && isDesk,
      canRequestCancellation: claimed && !pendingCancellation && canView && isDesk,
      canChangeSeller: isAdmin && claimed,
      canMarkContractSigned: isAdmin && row.status === 'PAID',
      canEditPartner: canEditSurcharges,
      canEditSecondSeat: canEditSurcharges && secondSeatAvailable(row),
      canEditPrices: isAdmin && beforePayment,
      canRenewFormLink:
        (row.status === 'CLOSED' || row.status === 'FORM_FILLED' || row.status === 'PAYMENT_REVIEW' || row.status === 'PAID') &&
        isFormPending(row) &&
        canView &&
        isDesk,
      canCancelDirectly:
        claimed && !pendingCancellation && canView && (isAdmin || (hasAnyRole(user.roles, ['LEADER']) && canManage)),
    };
  }

  /** ADMIN decide qualquer pedido; LEADER só o de vendedor do próprio time; ninguém decide o pedido em que é o vendedor. */
  async canDecidePayment(user: AuthUser, sellerId: string | null, tx: DbClient = this.prisma): Promise<boolean> {
    if (sellerId === user.id) return false;
    if (hasAnyRole(user.roles, ROLE_GROUPS.ADMIN)) return true;
    if (!hasAnyRole(user.roles, ['LEADER']) || sellerId === null) return false;
    return this.team.isMember(user.id, sellerId, tx);
  }

  async detail(row: OrderRow, user: AuthUser): Promise<OrderDetail> {
    const base = this.listItem(row);
    const paid = base.paidCents;
    return {
      ...base,
      eventId: row.eventId,
      ticketId: row.ticketId,
      createdBy: row.createdBy,
      items: row.items.map((item) => ({
        id: item.id,
        product: {
          id: item.product.id,
          name: item.product.name,
          logoKey: item.product.logoKey as OrderListItem['products'][number]['logoKey'],
          logoUrl: item.product.logoFileId ? productLogoUrl(item.product.logoFileId) : null,
          logoLightUrl: item.product.logoLightFileId ? productLogoUrl(item.product.logoLightFileId) : null,
        },
        condition: item.condition,
        unitPriceCents: item.unitPriceCents,
        negotiated: item.negotiated,
      })),
      subtotalCents: row.subtotalCents,
      partnerSurchargeCents: row.partnerSurchargeCents,
      secondSeatSurchargeCents: row.secondSeatSurchargeCents,
      secondSeatAvailable: secondSeatAvailable(row),
      partner: toOrderPartner(row.partner),
      discountBps: row.discountBps,
      discountApprovedBy: row.discountApprovedBy,
      refundedCents: row.refundedCents,
      balanceCents: Math.max(0, row.totalCents - row.refundedCents - paid),
      contractSignedAt: row.contractSignedAt ? row.contractSignedAt.toISOString() : null,
      canceledAt: row.canceledAt ? row.canceledAt.toISOString() : null,
      cancelReason: row.cancelReason,
      formUrl: row.formNonce ? this.formToken.urlFor(row.id, row.formNonce) : null,
      formExpiresAt: row.formExpiresAt ? row.formExpiresAt.toISOString() : null,
      formPending: isFormPending(row),
      payments: row.payments.map(toPayment),
      discountRequests: row.discountRequests.map((request) => toDiscountRequest(request, row)),
      cancellationRequests: row.cancellations.map((request) => toCancellationRequest(request, row)),
      paymentApproval: this.latestApproval(row),
      balancePlan:
        row.balancePlanConfirmedAt && row.downPaymentCents !== null && row.balanceInstallments !== null
          ? {
              downPaymentCents: row.downPaymentCents,
              balanceInstallments: row.balanceInstallments,
              balanceNote: row.balanceNote,
              confirmedAt: row.balancePlanConfirmedAt.toISOString(),
            }
          : null,
      permissions: await this.permissions(row, user),
    };
  }

  /** A mais recente: a pendente (se houver) ou a última decidida. */
  private latestApproval(row: OrderRow): PaymentApproval | null {
    const approvals = row.paymentApprovals;
    const chosen = approvals.find((approval) => approval.status === 'PENDING') ?? approvals.at(-1);
    return chosen ? toPaymentApproval(chosen, row, row.payments) : null;
  }

  /** Carrega (com checagem de visibilidade) e monta o detalhe. */
  async detailFor(orderId: string, user: AuthUser, tx: DbClient = this.prisma): Promise<OrderDetail> {
    return this.detail(await this.loadVisible(orderId, user, tx), user);
  }
}
