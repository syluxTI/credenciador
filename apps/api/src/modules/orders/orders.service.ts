import { Injectable } from '@nestjs/common';
import {
  CLAIMING_ORDER_STATUSES,
  detectDocumentType,
  hasAnyRole,
  normalizeDocument,
  normalizeSearchText,
  orderTotalCents,
  partnerSurchargeCents,
  resolvePeriodRange,
  secondSeatSurchargeCents,
  ROLE_GROUPS,
  todayInTimezone,
  buildPaginated,
  type ChangeOrderSellerRequest,
  type CreateOrderRequest,
  type ListOrdersQuery,
  type OrderDetail,
  type OrderItemInput,
  type OrderListResponse,
  type OrderProductTotal,
  type SetOrderPartnerRequest,
  type SetOrderSecondSeatRequest,
  type UpdateOrderItemsRequest,
  type UpdateOrderPricesRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { OrderAccessPolicy } from '../../core/access/order-access.policy.js';
import { OrderFormTokenService } from '../../core/order-form-token/order-form-token.service.js';
import type { Event, Prisma } from '../../generated/prisma/client.js';
import { type DbClient, PrismaService, type TxClient } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { EventsService } from '../events/events.service.js';
import { productLogoUrl } from '../files/product-logo-url.js';
import { isProductAvailable, ProductsService } from '../products/products.service.js';
import { OrderEventsService } from './order-events.service.js';
import {
  formExpiryFrom,
  formatHourMinute,
  lockCustomer,
  lockOrder,
  lockProduct,
  rangeToInstants,
} from './order-support.js';
import { isFormPending, ORDER_INCLUDE, OrderViewService, paidCentsOf } from './order-view.service.js';

interface PricedItem {
  productId: string;
  condition: OrderItemInput['condition'];
  unitPriceCents: number;
  negotiated: boolean;
}

function surchargesOf(subtotalCents: number, includesPartner: boolean, includesSecondSeat: boolean) {
  return {
    partnerSurchargeCents: includesPartner ? partnerSurchargeCents(subtotalCents) : 0,
    secondSeatSurchargeCents: includesSecondSeat ? secondSeatSurchargeCents(subtotalCents) : 0,
  };
}

const FORBIDDEN = (message: string): AppException => new AppException('FORBIDDEN', 403, message);
const NOT_FOUND = (): AppException => new AppException('NOT_FOUND', 404, 'Pedido não encontrado.');
const INVALID_STATE = (message: string): AppException => new AppException('ORDER_INVALID_STATE', 409, message);

/** Pedidos e tag (F8): montar, fechar com bloqueio de segundo vendedor, venda sem credenciamento, troca de tag. */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly products: ProductsService,
    private readonly policy: OrderAccessPolicy,
    private readonly view: OrderViewService,
    private readonly effects: OrderEventsService,
    private readonly formToken: OrderFormTokenService,
    private readonly audit: AuditService,
    private readonly customers: CustomersService,
  ) {}

  // ── Consultas ─────────────────────────────────────────────────────────────

  async list(query: ListOrdersQuery, user: AuthUser): Promise<OrderListResponse> {
    const event = await this.events.resolve();
    const visibility = await this.view.visibilityWhere(user);
    const isDesk = hasAnyRole(user.roles, ROLE_GROUPS.CASHIER_DESK);
    if (query.scope === 'CASHIER_QUEUE' && !isDesk) throw FORBIDDEN('A fila do caixa é só do caixa.');

    const and: Prisma.OrderWhereInput[] = [{ eventId: event.id }, visibility];
    if (query.scope === 'MINE') and.push({ OR: [{ sellerId: user.id }, { createdById: user.id }] });
    if (query.scope === 'CASHIER_QUEUE') and.push({ status: { in: ['CLOSED', 'FORM_FILLED'] } });
    if (query.status) and.push({ status: query.status });
    if (query.customerId) and.push({ customerId: query.customerId });
    if (query.sellerId) and.push({ sellerId: query.sellerId });
    if (query.period !== 'ALL') {
      const days = event.days.map((day) => day.toISOString().slice(0, 10));
      const windowEnd = event.goalWindowEnd ? event.goalWindowEnd.toISOString().slice(0, 10) : null;
      and.push({ closedAt: rangeToInstants(resolvePeriodRange(query.period, days, windowEnd), event.timezone) });
    }
    if (query.q) and.push(this.searchWhere(query.q));
    const where: Prisma.OrderWhereInput = { AND: and };

    const [rows, total, queue, productTotals, sum] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: ORDER_INCLUDE,
        orderBy: query.scope === 'CASHIER_QUEUE' ? [{ closedAt: 'asc' }, { number: 'asc' }] : [{ createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.order.count({ where }),
      this.prisma.order.aggregate({
        where: { AND: [{ eventId: event.id }, visibility, { status: { in: ['CLOSED', 'FORM_FILLED'] } }] },
        _count: { _all: true },
        _sum: { totalCents: true },
      }),
      this.productTotals(where),
      this.prisma.order.aggregate({ where: { AND: [where, { status: { not: 'CANCELED' } }] }, _sum: { totalCents: true } }),
    ]);
    return {
      ...buildPaginated(
        rows.map((row) => this.view.listItem(row)),
        total,
        query.page,
        query.pageSize,
      ),
      queueCount: queue._count._all,
      queueCents: queue._sum.totalCents ?? 0,
      productTotals,
      totalCents: sum._sum.totalCents ?? 0,
    };
  }

  private async productTotals(where: Prisma.OrderWhereInput): Promise<OrderProductTotal[]> {
    const items = await this.prisma.orderItem.findMany({
      where: { order: { AND: [where, { status: { not: 'CANCELED' } }] } },
      select: {
        unitPriceCents: true,
        product: { select: { id: true, name: true, logoKey: true, logoFileId: true, logoLightFileId: true, sortOrder: true } },
        order: { select: { status: true } },
      },
    });
    const rows = new Map<string, OrderProductTotal & { sortOrder: number }>();
    for (const item of items) {
      const product = item.product;
      const row = rows.get(product.id) ?? {
        product: {
          id: product.id,
          name: product.name,
          logoKey: product.logoKey as OrderProductTotal['product']['logoKey'],
          logoUrl: product.logoFileId ? productLogoUrl(product.logoFileId) : null,
          logoLightUrl: product.logoLightFileId ? productLogoUrl(product.logoLightFileId) : null,
        },
        count: 0,
        totalCents: 0,
        paidCents: 0,
        sortOrder: product.sortOrder,
      };
      row.count += 1;
      row.totalCents += item.unitPriceCents;
      if (item.order.status === 'PAID' || item.order.status === 'CONTRACT_SIGNED') row.paidCents += item.unitPriceCents;
      rows.set(product.id, row);
    }
    return [...rows.values()]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.product.name.localeCompare(b.product.name))
      .map(({ sortOrder: _sortOrder, ...row }) => row);
  }

  private searchWhere(q: string): Prisma.OrderWhereInput {
    const digits = q.replace(/\D/g, '');
    if (digits.length === q.replace(/[.\-/\s#]/g, '').length && digits.length > 0) {
      if (digits.length === 11 || digits.length === 14) return { customer: { document: digits } };
      if (digits.length <= 9) return { number: Number(digits) };
    }
    return { customer: { nameSearch: { contains: normalizeSearchText(q) } } };
  }

  get(orderId: string, user: AuthUser): Promise<OrderDetail> {
    return this.view.detailFor(orderId, user);
  }

  // ── Criação ───────────────────────────────────────────────────────────────

  async create(input: CreateOrderRequest, user: AuthUser, request: Request): Promise<OrderDetail> {
    if (input.manual) return this.createManual(input, user, request);
    const allowed = hasAnyRole(user.roles, input.direct ? ROLE_GROUPS.CASHIER_DESK : ROLE_GROUPS.SALES);
    if (!allowed) {
      throw FORBIDDEN(input.direct ? 'Só o caixa registra venda sem credenciamento.' : 'Seu perfil não monta pedidos.');
    }
    const event = await this.events.requireActive();

    const orderId = await this.prisma.$transaction(async (tx) => {
      const customer = input.customerId
        ? await tx.customer.findUnique({ where: { id: input.customerId }, select: { id: true } })
        : await this.upsertCustomer(tx, input.newCustomer as NonNullable<CreateOrderRequest['newCustomer']>);
      if (!customer) throw new AppException('NOT_FOUND', 404, 'Participante não encontrado.');
      await lockCustomer(tx, customer.id);
      if (input.direct) {
        // Venda direta já ocupa vaga: trava os produtos em ordem estável (igual ao fechamento).
        for (const productId of [...new Set(input.items.map((item) => item.productId))].sort()) {
          await lockProduct(tx, productId);
        }
      }
      const priced = await this.priceItems(tx, event, input.items);
      const ticket = await tx.ticket.findFirst({
        where: { eventId: event.id, customerId: customer.id, status: { not: 'REVOKED' } },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      const subtotal = priced.reduce((sum, item) => sum + item.unitPriceCents, 0);
      const now = new Date();
      if (input.direct) {
        await this.assertNotClaimed(tx, event, customer.id, priced, null);
      }
      const created = await tx.order.create({
        data: {
          eventId: event.id,
          customerId: customer.id,
          ticketId: ticket?.id ?? null,
          channel: input.direct ? 'CASHIER' : 'SELLER',
          status: input.direct ? 'CLOSED' : 'OPEN',
          sellerId: null,
          createdById: user.id,
          subtotalCents: subtotal,
          totalCents: subtotal,
          closedAt: input.direct ? now : null,
          formExpiresAt: input.direct ? formExpiryFrom(now) : null,
          items: { create: priced },
        },
        select: { id: true },
      });
      if (input.direct) {
        const token = this.formToken.issue(created.id);
        await tx.order.update({
          where: { id: created.id },
          data: { formNonce: new Uint8Array(token.nonce), formTokenHash: token.tokenHash },
        });
      }
      await this.audit.record(
        {
          action: 'order.created',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'order',
          entityId: created.id,
          eventId: event.id,
          metadata: {
            direct: input.direct,
            customerId: customer.id,
            newCustomer: input.newCustomer !== undefined,
            items: priced.length,
            subtotalCents: subtotal,
          },
          request,
        },
        tx,
      );
      return created.id;
    });
    await this.effects.changed(orderId);
    return this.view.detailFor(orderId, user);
  }

  private async createManual(input: CreateOrderRequest, admin: AuthUser, request: Request): Promise<OrderDetail> {
    if (!hasAnyRole(admin.roles, ROLE_GROUPS.ADMIN)) throw FORBIDDEN('Só o admin lança venda manual.');
    const event = await this.events.requireActive();
    const sellerId = input.sellerId ?? null;
    const seller = sellerId ? await this.requireSeller(this.prisma, sellerId) : null;
    const customerId =
      input.customerId ??
      (
        await this.customers.create(
          { ...(input.newCustomer as NonNullable<CreateOrderRequest['newCustomer']>), checkIn: false },
          admin,
          request,
        )
      ).customerId;

    const orderId = await this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: customerId }, select: { id: true } });
      if (!customer) throw new AppException('NOT_FOUND', 404, 'Participante não encontrado.');
      await lockCustomer(tx, customer.id);
      for (const productId of [...new Set(input.items.map((item) => item.productId))].sort()) {
        await lockProduct(tx, productId);
      }
      const priced = await this.priceItems(tx, event, input.items, undefined, true);
      if (input.includesSecondSeat) await this.assertSecondSeatAllowed(tx, priced);
      const ticket = await tx.ticket.findFirst({
        where: { eventId: event.id, customerId: customer.id, status: { not: 'REVOKED' } },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      const subtotal = priced.reduce((sum, item) => sum + item.unitPriceCents, 0);
      const now = new Date();
      await this.assertNotClaimed(tx, event, customer.id, priced, sellerId);
      const created = await tx.order.create({
        data: {
          eventId: event.id,
          customerId: customer.id,
          ticketId: ticket?.id ?? null,
          channel: sellerId ? 'SELLER' : 'CASHIER',
          status: 'CLOSED',
          sellerId,
          createdById: admin.id,
          subtotalCents: subtotal,
          ...surchargesOf(subtotal, input.includesPartner, input.includesSecondSeat),
          includesPartner: input.includesPartner,
          includesSecondSeat: input.includesSecondSeat,
          totalCents: orderTotalCents(subtotal, 0, input.includesPartner, input.includesSecondSeat),
          closedAt: now,
          formExpiresAt: formExpiryFrom(now),
          items: { create: priced },
        },
        select: { id: true, totalCents: true },
      });
      const token = this.formToken.issue(created.id);
      await tx.order.update({
        where: { id: created.id },
        data: { formNonce: new Uint8Array(token.nonce), formTokenHash: token.tokenHash },
      });
      await this.audit.record(
        {
          action: 'order.created',
          outcome: 'SUCCESS',
          actor: { userId: admin.id, roles: admin.roles, label: admin.name },
          entityType: 'order',
          entityId: created.id,
          eventId: event.id,
          metadata: {
            manual: true,
            customerId: customer.id,
            newCustomer: input.newCustomer !== undefined,
            sellerId,
            sellerName: seller?.displayName ?? null,
            items: priced.length,
            negotiatedItems: priced.filter((item) => item.negotiated).length,
            includesPartner: input.includesPartner,
            includesSecondSeat: input.includesSecondSeat,
            subtotalCents: subtotal,
            totalCents: created.totalCents,
          },
          request,
        },
        tx,
      );
      await this.audit.record(
        {
          action: 'order.closed',
          outcome: 'SUCCESS',
          actor: { userId: admin.id, roles: admin.roles, label: admin.name },
          entityType: 'order',
          entityId: created.id,
          eventId: event.id,
          metadata: { sellerId, closedById: admin.id, totalCents: created.totalCents, manual: true },
          request,
        },
        tx,
      );
      return created.id;
    });
    await this.effects.changed(orderId);
    return this.view.detailFor(orderId, admin);
  }

  private async requireSeller(db: DbClient, sellerId: string): Promise<{ id: string; displayName: string }> {
    const user = await db.user.findUnique({
      where: { id: sellerId },
      select: { id: true, displayName: true, status: true, roles: true },
    });
    if (!user || user.status !== 'ACTIVE' || !hasAnyRole(user.roles, ROLE_GROUPS.SALES)) {
      throw new AppException('VALIDATION_ERROR', 422, 'Escolha uma pessoa ativa com perfil de vendas.', {
        details: [{ path: 'sellerId', message: 'Pessoa inválida para a tag' }],
      });
    }
    return { id: user.id, displayName: user.displayName };
  }

  private async assertSecondSeatAllowed(tx: DbClient, items: readonly { productId: string }[]): Promise<void> {
    const allowed = await tx.product.count({
      where: { id: { in: [...new Set(items.map((item) => item.productId))] }, secondSeatEnabled: true },
    });
    if (allowed === 0) {
      throw new AppException('VALIDATION_ERROR', 422, 'A segunda cadeira só vale para produto que a permite (Academia Empresarial).', {
        details: [{ path: 'includesSecondSeat', message: 'Produto sem segunda cadeira' }],
      });
    }
  }

  private async upsertCustomer(tx: TxClient, input: NonNullable<CreateOrderRequest['newCustomer']>): Promise<{ id: string }> {
    const document = normalizeDocument(input.document);
    const existing = await tx.customer.findUnique({ where: { document }, select: { id: true } });
    if (existing) return existing;
    const documentType = detectDocumentType(document);
    if (!documentType) throw new AppException('VALIDATION_ERROR', 422, 'CPF ou CNPJ inválido.');
    return tx.customer.create({
      data: {
        document,
        documentType,
        name: input.name,
        nameSearch: normalizeSearchText(input.name),
        email: input.email ?? null,
        phone: input.phone ?? null,
        phoneOriginal: input.phone ?? null,
        company: input.company ?? null,
        companySearch: input.company ? normalizeSearchText(input.company) : '',
      },
      select: { id: true },
    });
  }

  /** Preço do cardápio no momento + disponibilidade (ativo, validade, vagas). */
  private async priceItems(
    tx: DbClient,
    event: Pick<Event, 'id'>,
    items: readonly OrderItemInput[],
    excludeOrderId?: string,
    allowNegotiated = false,
  ): Promise<PricedItem[]> {
    const ids = [...new Set(items.map((item) => item.productId))];
    const rows = await tx.product.findMany({ where: { id: { in: ids }, eventId: event.id } });
    const sold = await this.products.soldCounts(ids, tx, excludeOrderId);
    const requested = new Map<string, number>();
    const now = new Date();
    return items.map((item) => {
      const product = rows.find((row) => row.id === item.productId);
      const count = (requested.get(item.productId) ?? 0) + 1;
      requested.set(item.productId, count);
      if (!product || !isProductAvailable(product, (sold.get(product.id) ?? 0) + count - 1, now)) {
        throw new AppException(
          'PRODUCT_UNAVAILABLE',
          409,
          `${product?.name ?? 'Este produto'} não está disponível: inativo, fora da validade ou sem vagas.`,
        );
      }
      const unit = item.condition === 'CASH' ? product.cashPriceCents : product.installmentPriceCents;
      if (unit === null) {
        throw new AppException('VALIDATION_ERROR', 422, `${product.name} não tem condição parcelada.`, {
          details: [{ path: 'items', message: `${product.name} não tem condição parcelada` }],
        });
      }
      const negotiated = allowNegotiated && item.unitPriceCents !== undefined && item.unitPriceCents !== unit;
      return { productId: product.id, condition: item.condition, unitPriceCents: negotiated ? (item.unitPriceCents as number) : unit, negotiated };
    });
  }

  /** Bloqueio de segundo vendedor: outro vendedor (ou o caixa) já segura este produto com este participante. */
  private async assertNotClaimed(
    tx: DbClient,
    event: Pick<Event, 'timezone'>,
    customerId: string,
    items: readonly { productId: string }[],
    sellerId: string | null,
    excludeOrderId?: string,
  ): Promise<void> {
    const productIds = [...new Set(items.map((item) => item.productId))];
    const other = await tx.order.findFirst({
      where: {
        customerId,
        status: { in: [...CLAIMING_ORDER_STATUSES] },
        ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
        items: { some: { productId: { in: productIds } } },
        ...(sellerId === null ? { sellerId: { not: null } } : { OR: [{ sellerId: null }, { sellerId: { not: sellerId } }] }),
      },
      orderBy: { closedAt: 'asc' },
      select: { number: true, closedAt: true, seller: { select: { displayName: true } } },
    });
    if (!other) return;
    const sellerName = other.seller?.displayName ?? 'Caixa';
    const closedAt = other.closedAt ?? new Date();
    throw new AppException(
      'PRODUCT_ALREADY_CLAIMED',
      409,
      `Já atribuído a ${sellerName} às ${formatHourMinute(closedAt, event.timezone)}.`,
      { meta: { sellerName, closedAt: closedAt.toISOString(), orderNumber: other.number } },
    );
  }

  // ── Itens, fechar, descartar ──────────────────────────────────────────────

  private async loadManaged(orderId: string, user: AuthUser, tx: DbClient, requireSales = true) {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw NOT_FOUND();
    if (!(await this.policy.canView(user, order, tx))) throw NOT_FOUND();
    if (!(await this.policy.canManage(user, order, tx)) || (requireSales && !hasAnyRole(user.roles, ROLE_GROUPS.SALES))) {
      throw FORBIDDEN('Você não pode alterar este pedido.');
    }
    return order;
  }

  async updateItems(orderId: string, input: UpdateOrderItemsRequest, user: AuthUser, request: Request): Promise<OrderDetail> {
    const event = await this.events.requireActive();
    await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await this.loadManaged(orderId, user, tx);
      if (order.status !== 'OPEN') throw INVALID_STATE('O pedido já foi fechado; os itens não podem mudar.');
      const priced = await this.priceItems(tx, event, input.items, orderId);
      const subtotal = priced.reduce((sum, item) => sum + item.unitPriceCents, 0);
      const rowsAllowSecondSeat = new Set(
        (
          await tx.product.findMany({
            where: { id: { in: [...new Set(priced.map((item) => item.productId))] }, secondSeatEnabled: true },
            select: { id: true },
          })
        ).map((row) => row.id),
      );
      await tx.orderItem.deleteMany({ where: { orderId } });
      await tx.orderItem.createMany({ data: priced.map((item) => ({ ...item, orderId })) });
      // Alterar itens zera o desconto (e retira o pedido de desconto pendente).
      await tx.discountRequest.updateMany({
        where: { orderId, status: 'PENDING' },
        data: { status: 'WITHDRAWN', decidedAt: new Date(), decisionNote: 'Itens do pedido alterados' },
      });
      // O sócio é mantido: o acréscimo é recalculado sobre o novo subtotal.
      const includesSecondSeat = order.includesSecondSeat && priced.some((item) => rowsAllowSecondSeat.has(item.productId));
      await tx.order.update({
        where: { id: orderId },
        data: {
          subtotalCents: subtotal,
          ...surchargesOf(subtotal, order.includesPartner, includesSecondSeat),
          includesSecondSeat,
          totalCents: orderTotalCents(subtotal, 0, order.includesPartner, includesSecondSeat),
          discountBps: 0,
          discountApprovedById: null,
        },
      });
      await this.audit.record(
        {
          action: 'order.items_updated',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          metadata: { items: priced.length, subtotalCents: subtotal, discountReset: order.discountBps > 0 },
          request,
        },
        tx,
      );
    });
    await this.effects.changed(orderId);
    return this.view.detailFor(orderId, user);
  }

  async close(orderId: string, user: AuthUser, request: Request): Promise<OrderDetail> {
    const event = await this.events.requireActive();
    await this.prisma.$transaction(async (tx) => {
      const probe = await tx.order.findUnique({ where: { id: orderId }, select: { customerId: true } });
      if (!probe) throw NOT_FOUND();
      // 1) trava do participante: serializa quem fecha o mesmo cliente (bloqueio de segundo vendedor).
      await lockCustomer(tx, probe.customerId);
      await lockOrder(tx, orderId);
      const order = await this.loadManaged(orderId, user, tx);
      if (order.status !== 'OPEN') throw INVALID_STATE('Este pedido não está aberto.');
      // A tag é de quem montou o pedido: líder não toma a tag do vendedor do time.
      if (order.createdById !== user.id && !hasAnyRole(user.roles, ROLE_GROUPS.ADMIN)) {
        throw FORBIDDEN('Só quem montou o pedido fecha com a própria tag.');
      }
      const tagOwnerId = order.createdById ?? user.id;
      const items = await tx.orderItem.findMany({ where: { orderId }, select: { productId: true } });
      if (items.length === 0) throw INVALID_STATE('O pedido não tem itens.');
      const pending = await tx.discountRequest.count({ where: { orderId, status: 'PENDING' } });
      if (pending > 0) {
        throw new AppException('DISCOUNT_PENDING', 409, 'Há um pedido de desconto aguardando decisão. Aguarde ou retire o pedido.');
      }
      // 2) trava dos produtos (ordem estável): vagas.
      const productIds = [...new Set(items.map((item) => item.productId))].sort();
      for (const productId of productIds) await lockProduct(tx, productId);
      const products = await tx.product.findMany({ where: { id: { in: productIds } } });
      const sold = await this.products.soldCounts(productIds, tx, orderId);
      const now = new Date();
      for (const product of products) {
        const mine = items.filter((item) => item.productId === product.id).length;
        if (!isProductAvailable(product, (sold.get(product.id) ?? 0) + mine - 1, now)) {
          throw new AppException('PRODUCT_UNAVAILABLE', 409, `${product.name} não está mais disponível.`);
        }
      }
      // 3) bloqueio de segundo vendedor.
      await this.assertNotClaimed(tx, event, order.customerId, items, tagOwnerId, orderId);
      const token = this.formToken.issue(orderId);
      await tx.order.update({
        where: { id: orderId },
        data: {
          status: 'CLOSED',
          sellerId: tagOwnerId,
          closedAt: now,
          formExpiresAt: formExpiryFrom(now),
          formNonce: new Uint8Array(token.nonce),
          formTokenHash: token.tokenHash,
        },
      });
      await this.audit.record(
        {
          action: 'order.closed',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          metadata: { sellerId: tagOwnerId, closedById: user.id, totalCents: order.totalCents },
          request,
        },
        tx,
      );
    });
    await this.effects.changed(orderId);
    return this.view.detailFor(orderId, user);
  }

  /** Marca/desmarca o sócio (+30%): recalcula acréscimo e total. Só sem pagamento e antes de PAID. */
  async setPartner(orderId: string, input: SetOrderPartnerRequest, user: AuthUser, request: Request): Promise<OrderDetail> {
    const changed = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await this.loadManaged(orderId, user, tx);
      if (order.status !== 'OPEN' && order.status !== 'CLOSED' && order.status !== 'FORM_FILLED') {
        throw INVALID_STATE('O sócio não pode mais ser alterado: o pedido já foi pago ou encerrado.');
      }
      if ((await tx.payment.count({ where: { orderId } })) > 0) {
        throw INVALID_STATE('O pedido já tem pagamento registrado; o valor do sócio não pode mudar.');
      }
      if (order.includesPartner === input.includesPartner) return false;
      const surcharge = input.includesPartner ? partnerSurchargeCents(order.subtotalCents) : 0;
      const totalCents = orderTotalCents(order.subtotalCents, order.discountBps, input.includesPartner, order.includesSecondSeat);
      await tx.order.update({
        where: { id: orderId },
        data: { includesPartner: input.includesPartner, partnerSurchargeCents: surcharge, totalCents },
      });
      if (!input.includesPartner) {
        // Desmarcar apaga os dados do sócio: a linha do sócio e a cópia nas respostas do formulário (vão para o contrato).
        await tx.orderPartner.deleteMany({ where: { orderId } });
        const form = await tx.orderContractForm.findUnique({ where: { orderId }, select: { answers: true } });
        const answers = form?.answers;
        if (answers && typeof answers === 'object' && !Array.isArray(answers) && 'partner' in answers) {
          await tx.orderContractForm.update({
            where: { orderId },
            data: { answers: { ...answers, includesPartner: false, partner: null } },
          });
        }
      }
      await this.audit.record(
        {
          action: 'order.partner_changed',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          metadata: {
            source: 'staff',
            before: { includesPartner: order.includesPartner, totalCents: order.totalCents },
            after: { includesPartner: input.includesPartner, totalCents },
          },
          request,
        },
        tx,
      );
      return true;
    });
    if (changed) await this.effects.changed(orderId);
    return this.view.detailFor(orderId, user);
  }

  async setSecondSeat(orderId: string, input: SetOrderSecondSeatRequest, user: AuthUser, request: Request): Promise<OrderDetail> {
    const changed = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await this.loadManaged(orderId, user, tx);
      if (order.status !== 'OPEN' && order.status !== 'CLOSED' && order.status !== 'FORM_FILLED') {
        throw INVALID_STATE('A segunda cadeira não pode mais ser alterada: o pedido já foi pago ou encerrado.');
      }
      if ((await tx.payment.count({ where: { orderId } })) > 0) {
        throw INVALID_STATE('O pedido já tem pagamento registrado; o valor da segunda cadeira não pode mudar.');
      }
      if (order.includesSecondSeat === input.includesSecondSeat) return false;
      if (input.includesSecondSeat) {
        const items = await tx.orderItem.findMany({ where: { orderId }, select: { productId: true } });
        await this.assertSecondSeatAllowed(tx, items);
      }
      const surcharge = input.includesSecondSeat ? secondSeatSurchargeCents(order.subtotalCents) : 0;
      const totalCents = orderTotalCents(order.subtotalCents, order.discountBps, order.includesPartner, input.includesSecondSeat);
      await tx.order.update({
        where: { id: orderId },
        data: { includesSecondSeat: input.includesSecondSeat, secondSeatSurchargeCents: surcharge, totalCents },
      });
      await this.audit.record(
        {
          action: 'order.second_seat_changed',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          metadata: {
            before: { includesSecondSeat: order.includesSecondSeat, totalCents: order.totalCents },
            after: { includesSecondSeat: input.includesSecondSeat, totalCents },
          },
          request,
        },
        tx,
      );
      return true;
    });
    if (changed) await this.effects.changed(orderId);
    return this.view.detailFor(orderId, user);
  }

  async updatePrices(orderId: string, input: UpdateOrderPricesRequest, admin: AuthUser, request: Request): Promise<OrderDetail> {
    await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: { orderBy: { createdAt: 'asc' } }, payments: { select: { amountCents: true, rejectedAt: true } } },
      });
      if (!order) throw NOT_FOUND();
      if (order.status !== 'OPEN' && order.status !== 'CLOSED' && order.status !== 'FORM_FILLED') {
        throw INVALID_STATE('Os valores só podem ser alterados antes do pagamento ser quitado.');
      }
      const byId = new Map(input.items.map((item) => [item.id, item.unitPriceCents]));
      for (const id of byId.keys()) {
        if (!order.items.some((item) => item.id === id)) {
          throw new AppException('VALIDATION_ERROR', 422, 'Item não pertence a este pedido.', {
            details: [{ path: 'items', message: 'Item não pertence a este pedido' }],
          });
        }
      }
      const products = await tx.product.findMany({
        where: { id: { in: [...new Set(order.items.map((item) => item.productId))] } },
        select: { id: true, cashPriceCents: true, installmentPriceCents: true },
      });
      const nextItems = order.items.map((item) => {
        const next = byId.get(item.id);
        if (next === undefined) return { id: item.id, unitPriceCents: item.unitPriceCents, negotiated: item.negotiated };
        const product = products.find((row) => row.id === item.productId);
        const list = item.condition === 'CASH' ? product?.cashPriceCents : product?.installmentPriceCents;
        return { id: item.id, unitPriceCents: next, negotiated: next !== list };
      });
      const subtotal = nextItems.reduce((sum, item) => sum + item.unitPriceCents, 0);
      const totalCents = orderTotalCents(subtotal, order.discountBps, order.includesPartner, order.includesSecondSeat);
      const paid = paidCentsOf(order);
      if (totalCents < paid) {
        throw INVALID_STATE('O novo total fica abaixo do que já foi pago neste pedido.');
      }
      for (const item of nextItems) {
        await tx.orderItem.update({ where: { id: item.id }, data: { unitPriceCents: item.unitPriceCents, negotiated: item.negotiated } });
      }
      await tx.order.update({
        where: { id: orderId },
        data: {
          subtotalCents: subtotal,
          ...surchargesOf(subtotal, order.includesPartner, order.includesSecondSeat),
          totalCents,
        },
      });
      await this.audit.record(
        {
          action: 'order.prices_changed',
          outcome: 'SUCCESS',
          actor: { userId: admin.id, roles: admin.roles, label: admin.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          metadata: {
            reason: input.reason,
            before: {
              items: order.items.map((item) => ({ id: item.id, unitPriceCents: item.unitPriceCents })),
              subtotalCents: order.subtotalCents,
              totalCents: order.totalCents,
            },
            after: { items: nextItems.map((item) => ({ id: item.id, unitPriceCents: item.unitPriceCents })), subtotalCents: subtotal, totalCents },
          },
          request,
        },
        tx,
      );
    });
    await this.effects.changed(orderId);
    return this.view.detailFor(orderId, admin);
  }

  /** Renova por 7 dias a validade do link do formulário (o token não muda). Mesmo escopo de GET /orders/:id. */
  async renewFormLink(orderId: string, user: AuthUser, request: Request): Promise<OrderDetail> {
    await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { partner: { select: { orderId: true } } } });
      if (!order || !(await this.policy.canView(user, order, tx))) throw NOT_FOUND();
      if (order.status !== 'CLOSED' && order.status !== 'FORM_FILLED' && order.status !== 'PAYMENT_REVIEW' && order.status !== 'PAID') {
        throw INVALID_STATE('O link do formulário só pode ser renovado em pedido fechado ou pago.');
      }
      if (!isFormPending(order)) throw INVALID_STATE('O formulário deste pedido já está completo.');
      const expiresAt = formExpiryFrom(new Date());
      await tx.order.update({ where: { id: orderId }, data: { formExpiresAt: expiresAt } });
      await this.audit.record(
        {
          action: 'order.form_link_renewed',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          metadata: {
            orderNumber: order.number,
            previousExpiresAt: order.formExpiresAt ? order.formExpiresAt.toISOString() : null,
            expiresAt: expiresAt.toISOString(),
          },
          request,
        },
        tx,
      );
    });
    await this.effects.changed(orderId);
    return this.view.detailFor(orderId, user);
  }

  async discard(orderId: string, user: AuthUser, request: Request): Promise<OrderDetail> {
    await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order || !(await this.policy.canView(user, order, tx))) throw NOT_FOUND();
      const owner = order.sellerId === user.id || order.createdById === user.id;
      if (!owner && !hasAnyRole(user.roles, ROLE_GROUPS.ADMIN)) throw FORBIDDEN('Só quem montou o pedido (ou o admin) pode descartá-lo.');
      if (order.status !== 'OPEN') throw INVALID_STATE('Só pedidos abertos podem ser descartados.');
      const now = new Date();
      await tx.discountRequest.updateMany({
        where: { orderId, status: 'PENDING' },
        data: { status: 'WITHDRAWN', decidedAt: now, decisionNote: 'Pedido descartado' },
      });
      await tx.order.update({
        where: { id: orderId },
        data: { status: 'CANCELED', canceledAt: now, cancelReason: 'Pedido descartado' },
      });
      await this.audit.record(
        {
          action: 'order.discarded',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          request,
        },
        tx,
      );
    });
    await this.effects.changed(orderId);
    return this.view.detailFor(orderId, user);
  }

  // ── Admin: troca de tag e contrato ────────────────────────────────────────

  async changeSeller(orderId: string, input: ChangeOrderSellerRequest, admin: AuthUser, request: Request): Promise<OrderDetail> {
    const previousSellerId = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { seller: { select: { id: true, displayName: true } } },
      });
      if (!order) throw NOT_FOUND();
      if (order.status === 'OPEN' || order.status === 'CANCELED') {
        throw INVALID_STATE('A tag só pode ser trocada em pedido fechado.');
      }
      if (order.sellerId === input.sellerId) throw new AppException('CONFLICT', 409, 'O pedido já está com esta tag.');
      let next: { id: string; displayName: string } | null = null;
      if (input.sellerId !== null) {
        const user = await tx.user.findUnique({
          where: { id: input.sellerId },
          select: { id: true, displayName: true, status: true, roles: true },
        });
        if (!user || user.status !== 'ACTIVE' || !hasAnyRole(user.roles, ROLE_GROUPS.SALES)) {
          throw new AppException('VALIDATION_ERROR', 422, 'Escolha uma pessoa ativa com perfil de vendas.', {
            details: [{ path: 'sellerId', message: 'Pessoa inválida para a tag' }],
          });
        }
        next = user;
      }
      await tx.order.update({ where: { id: orderId }, data: { sellerId: next?.id ?? null } });
      await this.audit.record(
        {
          action: 'order.seller_changed',
          outcome: 'SUCCESS',
          actor: { userId: admin.id, roles: admin.roles, label: admin.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          metadata: {
            reason: input.reason,
            before: order.seller ? { id: order.seller.id, displayName: order.seller.displayName } : null,
            after: next ? { id: next.id, displayName: next.displayName } : null,
          },
          request,
        },
        tx,
      );
      return order.sellerId;
    });
    await this.effects.changed(orderId, previousSellerId ? [previousSellerId] : []);
    // Venda já contada: ranking, vendido individual e "última venda" da meta mudam de dono.
    const moved = await this.prisma.order.findUnique({ where: { id: orderId }, select: { eventId: true, status: true } });
    if (moved && (moved.status === 'PAID' || moved.status === 'CONTRACT_SIGNED')) this.effects.goalChanged(moved.eventId);
    return this.view.detailFor(orderId, admin);
  }

  async markContractSigned(orderId: string, admin: AuthUser, request: Request): Promise<OrderDetail> {
    await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw NOT_FOUND();
      if (order.status !== 'PAID') throw INVALID_STATE('O contrato só pode ser marcado como assinado em pedido pago.');
      await tx.order.update({ where: { id: orderId }, data: { status: 'CONTRACT_SIGNED', contractSignedAt: new Date() } });
      await this.audit.record(
        {
          action: 'order.contract_signed',
          outcome: 'SUCCESS',
          actor: { userId: admin.id, roles: admin.roles, label: admin.name },
          entityType: 'order',
          entityId: orderId,
          eventId: order.eventId,
          request,
        },
        tx,
      );
    });
    await this.effects.changed(orderId);
    return this.view.detailFor(orderId, admin);
  }

  /** Hoje no fuso do evento (usado por consultas de período). */
  todayOf(event: Pick<Event, 'timezone'>): string {
    return todayInTimezone(event.timezone);
  }
}
