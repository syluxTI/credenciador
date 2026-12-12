import { productLogoUrl } from '../files/product-logo-url.js';
import { Injectable } from '@nestjs/common';
import {
  type CheckinReport,
  type FinanceReport,
  type PanelOverview,
  type ReportPeriod,
  type SalesReport,
  type PaymentMethod,
  type TicketTier,
  AWAITING_PAYMENT_STATUSES,
  ticketTierFromCategory,
} from '@credenciador/shared';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { TeamScope } from '../../core/access/team-scope.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { GoalService } from '../goal/goal.service.js';
import { RankingService } from '../ranking/ranking.service.js';
import { EventsService } from '../events/events.service.js';
import {
  allocateTotal,
  buildContext,
  hourlySeries,
  instantInRange,
  inRange,
  localDate,
  localHour,
  peakOf,
  type ReportContext,
  toRange,
} from './report-context.js';
import { isPaidStatus, netCents, ReportMetricsService } from './report-metrics.service.js';

const awaiting: readonly string[] = AWAITING_PAYMENT_STATUSES;
const share = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 10_000) / 10_000 : 0);
const dateOnly = (value: Date): string => value.toISOString().slice(0, 10);

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly metrics: ReportMetricsService,
    private readonly team: TeamScope,
    private readonly goal: GoalService,
    private readonly ranking: RankingService,
  ) {}

  async context(period: ReportPeriod): Promise<ReportContext> {
    return buildContext(await this.events.resolve(), period);
  }

  // ── Credenciamento ────────────────────────────────────────────────────────
  private async approvedValidations(ctx: ReportContext) {
    const rows = await this.prisma.ticketValidation.findMany({
      where: { eventId: ctx.event.id, outcome: 'APPROVED' },
      select: {
        ticketId: true,
        eventDay: true,
        method: true,
        entryPoint: true,
        createdAt: true,
        validatedById: true,
        validatedBy: { select: { displayName: true } },
        ticket: { select: { customerId: true, origin: true, category: { select: { name: true } } } },
      },
    });
    return rows.filter((row) => inRange(dateOnly(row.eventDay), ctx.range));
  }

  private async expectedCount(ctx: ReportContext): Promise<number> {
    if (ctx.event.expectedAttendance) return ctx.event.expectedAttendance;
    return this.prisma.ticket.count({ where: { eventId: ctx.event.id, status: { not: 'REVOKED' } } });
  }

  async checkins(period: ReportPeriod): Promise<CheckinReport> {
    const ctx = await this.context(period);
    const rows = await this.approvedValidations(ctx);
    const presentCustomers = new Set(rows.map((row) => row.ticket.customerId));
    const series = hourlySeries(rows.map((row) => localHour(row.createdAt, ctx.timezone)));

    const credentialers = new Map<string, { displayName: string; count: number }>();
    const entryPoints = new Map<string | null, number>();
    const methods = new Map<string, number>();
    for (const row of rows) {
      const current = credentialers.get(row.validatedById) ?? { displayName: row.validatedBy.displayName, count: 0 };
      current.count += 1;
      credentialers.set(row.validatedById, current);
      entryPoints.set(row.entryPoint, (entryPoints.get(row.entryPoint) ?? 0) + 1);
      methods.set(row.method, (methods.get(row.method) ?? 0) + 1);
    }

    const incidentRows = await this.prisma.checkinIncident.findMany({
      where: { eventId: ctx.event.id },
      select: { kind: true, eventDay: true },
    });
    const incidents = new Map<string, number>();
    for (const row of incidentRows) {
      if (inRange(dateOnly(row.eventDay), ctx.range)) incidents.set(row.kind, (incidents.get(row.kind) ?? 0) + 1);
    }

    // No-show: esperados (ingressos não revogados) x quem tem check-in aprovado no período.
    const tickets = await this.prisma.ticket.findMany({
      where: { eventId: ctx.event.id, status: { not: 'REVOKED' } },
      select: { id: true, origin: true, category: { select: { name: true } } },
    });
    const presentTickets = new Set(rows.map((row) => row.ticketId));
    const groups = new Map<
      string,
      { category: string | null; tier: TicketTier | null; origin: 'SALE' | 'COURTESY'; expected: number; present: number }
    >();
    for (const ticket of tickets) {
      const category = ticket.category?.name ?? null;
      const key = `${category ?? ''}|${ticket.origin}`;
      const group = groups.get(key) ?? {
        category,
        tier: ticketTierFromCategory(category),
        origin: ticket.origin,
        expected: 0,
        present: 0,
      };
      group.expected += 1;
      if (presentTickets.has(ticket.id)) group.present += 1;
      groups.set(key, group);
    }

    const day1 = ctx.days[0];
    const day2 = ctx.days[1];
    const allRows = period === 'ALL' ? rows : await this.approvedValidations(buildContext(ctx.event, 'ALL'));
    const on = (day: string | undefined): Set<string> =>
      new Set(allRows.filter((row) => dateOnly(row.eventDay) === day).map((row) => row.ticket.customerId));
    const set1 = on(day1);
    const set2 = on(day2);

    return {
      period,
      range: toRange(ctx.range),
      present: presentCustomers.size,
      expected: await this.expectedCount(ctx),
      arrivalsByHour: series,
      peakHour: peakOf(series),
      byCredentialer: [...credentialers.entries()]
        .map(([userId, v]) => ({ userId, displayName: v.displayName, count: v.count }))
        .sort((a, b) => b.count - a.count),
      byEntryPoint: [...entryPoints.entries()].map(([entryPoint, count]) => ({ entryPoint, count })).sort((a, b) => b.count - a.count),
      byMethod: [...methods.entries()].map(([method, count]) => ({ method: method as never, count })),
      incidents: [...incidents.entries()].map(([kind, count]) => ({ kind: kind as never, count })),
      noShow: [...groups.values()].map((g) => ({ ...g, absent: g.expected - g.present })),
      retention: { day1: set1.size, day2: set2.size, both: [...set1].filter((id) => set2.has(id)).length },
      generatedAt: new Date().toISOString(),
    };
  }

  // ── Visão geral ───────────────────────────────────────────────────────────
  async overview(period: ReportPeriod, user: AuthUser): Promise<PanelOverview> {
    const ctx = await this.context(period);
    const [rows, orders, expected] = await Promise.all([
      this.approvedValidations(ctx),
      this.metrics.loadOrders(ctx.event.id, null),
      this.expectedCount(ctx),
    ]);
    const series = hourlySeries(rows.map((row) => localHour(row.createdAt, ctx.timezone)));
    const manual = rows.filter((row) => row.method === 'MANUAL_SEARCH').length;
    const paid = this.metrics.paidIn(orders, ctx);
    const awaitingOrders = orders.filter((o) => awaiting.includes(o.status) && instantInRange(o.closedAt, ctx));
    return {
      period,
      range: toRange(ctx.range),
      checkins: { present: new Set(rows.map((row) => row.ticket.customerId)).size, expected },
      sales: {
        paidCents: paid.reduce((sum, o) => sum + netCents(o), 0),
        paidItems: paid.reduce((sum, o) => sum + o.items.length, 0),
        awaitingPaymentCount: awaitingOrders.length,
        awaitingPaymentCents: awaitingOrders.reduce((sum, o) => sum + o.totalCents, 0),
        directPaidCents: paid.filter((o) => !o.sellerId).reduce((sum, o) => sum + netCents(o), 0),
      },
      goal: await this.goal.getStatus(ctx.event.id),
      arrivalsByHour: series,
      peakHour: peakOf(series),
      qrShare: share(rows.length - manual, rows.length),
      manualShare: share(manual, rows.length),
      ranking: (await this.ranking.getRanking({ period, sort: 'VALUE', limit: 10 }, user, ctx.event.id)).entries,
      generatedAt: new Date().toISOString(),
    };
  }

  // ── Vendas (líder: só o time) ─────────────────────────────────────────────
  async sales(period: ReportPeriod, user: AuthUser): Promise<SalesReport> {
    const ctx = await this.context(period);
    const isAdmin = user.roles.includes('ADMIN');
    let sellerIds: string[] | null = null;
    let scopeLabel: string | null = null;
    if (!isAdmin) {
      sellerIds = await this.team.memberIdsWithLeader(user.id);
      scopeLabel = `Time ${user.displayName}`;
    }
    const orders = await this.metrics.loadOrders(ctx.event.id, sellerIds);
    const sold = orders.filter((o) => ['CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW', 'PAID', 'CONTRACT_SIGNED'].includes(o.status) && instantInRange(o.closedAt, ctx));
    const paid = this.metrics.paidIn(orders, ctx);

    const products = new Map<string, { product: { id: string; name: string; logoKey: string | null; logoFileId: string | null; logoLightFileId: string | null }; items: number; soldCents: number; paidCents: number }>();
    const entry = (item: ReportOrderItem) => {
      const row = products.get(item.productId) ?? { product: item.product, items: 0, soldCents: 0, paidCents: 0 };
      products.set(item.productId, row);
      return row;
    };
    for (const order of sold) {
      const parts = allocateTotal(order.items.map((i) => i.unitPriceCents), order.totalCents);
      order.items.forEach((item, index) => {
        const row = entry(item);
        row.items += 1;
        row.soldCents += parts[index] ?? 0;
      });
    }
    for (const order of paid) {
      const parts = allocateTotal(order.items.map((i) => i.unitPriceCents), netCents(order));
      order.items.forEach((item, index) => {
        entry(item).paidCents += parts[index] ?? 0;
      });
    }

    const funnelOrders = orders.filter((o) => (o.status === 'OPEN' ? inRange(localDateOf(o.createdAt, ctx), ctx.range) : instantInRange(o.closedAt ?? o.canceledAt, ctx)));
    const count = (...statuses: string[]) => funnelOrders.filter((o) => statuses.includes(o.status)).length;

    // Conversão por tipo de ingresso: ativos no período x compradores (com pedido pago no período).
    const rows = await this.approvedValidations(ctx);
    const activeByCustomer = new Map<string, string | null>();
    for (const row of rows) activeByCustomer.set(row.ticket.customerId, row.ticket.category?.name ?? null);
    const buyers = new Set(paid.map((o) => o.customerId));
    const conversion = new Map<string, { category: string | null; active: number; buyers: number }>();
    for (const [customerId, category] of activeByCustomer) {
      const key = category ?? '';
      const row = conversion.get(key) ?? { category, active: 0, buyers: 0 };
      row.active += 1;
      if (buyers.has(customerId)) row.buyers += 1;
      conversion.set(key, row);
    }

    const soldCents = sold.reduce((sum, o) => sum + o.totalCents, 0);
    const paidCents = paid.reduce((sum, o) => sum + netCents(o), 0);
    return {
      period,
      range: toRange(ctx.range),
      scopeLabel,
      totals: {
        soldCents,
        paidCents,
        orders: sold.length,
        items: sold.reduce((sum, o) => sum + o.items.length, 0),
        averageTicketCents: sold.length > 0 ? Math.round(soldCents / sold.length) : 0,
      },
      bySellerVsDirect: {
        sellerPaidCents: paid.filter((o) => o.sellerId).reduce((sum, o) => sum + netCents(o), 0),
        directPaidCents: paid.filter((o) => !o.sellerId).reduce((sum, o) => sum + netCents(o), 0),
      },
      byProduct: [...products.values()]
        .map((row) => ({ ...row, product: { id: row.product.id, name: row.product.name, logoKey: (row.product.logoKey as never) ?? null, logoUrl: row.product.logoFileId ? productLogoUrl(row.product.logoFileId) : null, logoLightUrl: row.product.logoLightFileId ? productLogoUrl(row.product.logoLightFileId) : null } }))
        .sort((a, b) => b.paidCents - a.paidCents || b.soldCents - a.soldCents),
      funnel: {
        open: count('OPEN'),
        closed: count('CLOSED'),
        // PAYMENT_REVIEW (pago, aguardando aprovação) ainda não é venda: fica junto do formulário preenchido.
        formFilled: count('FORM_FILLED', 'PAYMENT_REVIEW'),
        paid: count('PAID'),
        contractSigned: count('CONTRACT_SIGNED'),
        canceled: count('CANCELED'),
      },
      conversionByCategory: [...conversion.values()].map((row) => ({
        ...row,
        tier: ticketTierFromCategory(row.category),
        rate: share(row.buyers, row.active),
      })),
      ranking: await this.metrics.ranking(orders, ctx, user.id),
      generatedAt: new Date().toISOString(),
    };
  }

  // ── Financeiro ────────────────────────────────────────────────────────────
  async finance(period: ReportPeriod): Promise<FinanceReport> {
    const ctx = await this.context(period);
    const payments = await this.prisma.payment.findMany({
      where: { order: { eventId: ctx.event.id }, rejectedAt: null },
      select: { method: true, amountCents: true, reconciliation: true, createdAt: true },
    });
    const inPeriod = payments.filter((p) => instantInRange(p.createdAt, ctx));
    const byMethod = new Map<PaymentMethod, { count: number; amountCents: number }>();
    const rec = {
      registered: { count: 0, amountCents: 0 },
      checked: { count: 0, amountCents: 0 },
      divergent: { count: 0, amountCents: 0 },
    };
    for (const p of inPeriod) {
      const row = byMethod.get(p.method) ?? { count: 0, amountCents: 0 };
      row.count += 1;
      row.amountCents += p.amountCents;
      byMethod.set(p.method, row);
      const bucket = p.reconciliation === 'CHECKED' ? rec.checked : p.reconciliation === 'DIVERGENT' ? rec.divergent : rec.registered;
      bucket.count += 1;
      bucket.amountCents += p.amountCents;
    }
    const orders = await this.metrics.loadOrders(ctx.event.id, null);
    const pending = orders.filter((o) => awaiting.includes(o.status) && instantInRange(o.closedAt, ctx));
    // Pagamentos parciais de pedidos ainda em aberto abatem o pendente.
    const partial = await this.prisma.payment.groupBy({
      by: ['orderId'],
      where: { orderId: { in: pending.map((o) => o.id) }, rejectedAt: null },
      _sum: { amountCents: true },
    });
    const paidByOrder = new Map(partial.map((row) => [row.orderId, row._sum.amountCents ?? 0]));
    const pendingCents = pending.reduce((sum, o) => sum + Math.max(0, o.totalCents - (paidByOrder.get(o.id) ?? 0)), 0);

    const canceled = orders.filter((o) => o.status === 'CANCELED' && instantInRange(o.canceledAt, ctx));
    const partialRefunds = orders.filter((o) => o.status !== 'CANCELED' && o.refundedCents > 0 && isPaidStatus(o.status) && instantInRange(o.paidAt, ctx));
    return {
      period,
      range: toRange(ctx.range),
      byMethod: [...byMethod.entries()].map(([method, row]) => ({ method, ...row })),
      reconciliation: rec,
      pendingCents,
      cancellations: {
        count: canceled.length + partialRefunds.length,
        canceledCents: canceled.reduce((sum, o) => sum + o.totalCents, 0),
        refundedCents: [...canceled, ...partialRefunds].reduce((sum, o) => sum + o.refundedCents, 0),
      },
      generatedAt: new Date().toISOString(),
    };
  }
}

type ReportOrderItem = Awaited<ReturnType<ReportMetricsService['loadOrders']>>[number]['items'][number];
const localDateOf = (value: Date, ctx: ReportContext): string => localDate(value, ctx.timezone);
