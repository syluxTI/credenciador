import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  formatDocument,
  looksLikeNativeQr,
  normalizeSearchText,
  parseNativeQr,
  ticketTierFromCategory,
  type ListParticipantsQuery,
  type ParticipantDetail,
  type ParticipantListItem,
  type ParticipantListResponse,
  type RevealParticipantDocumentResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { displayName, documentMasked, ticketHolderName } from '../../core/customer-view.js';
import { TicketTokenService } from '../../core/ticket-token.service.js';
import type { Event, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from '../events/events.service.js';
import { documentPrefixOf } from '../tickets/tickets.service.js';
import { CLOSED_STATUSES, PAID_STATUSES, toNegotiation } from './negotiation.js';

const orderSelect = {
  id: true,
  number: true,
  status: true,
  createdAt: true,
  seller: { select: { id: true, displayName: true } },
} satisfies Prisma.OrderSelect;

const ticketInclude = (eventId: string) =>
  ({
    category: { select: { id: true, name: true } },
    customer: { include: { orders: { where: { eventId }, select: orderSelect } } },
  }) satisfies Prisma.TicketInclude;

type TicketRow = Prisma.TicketGetPayload<{ include: ReturnType<typeof ticketInclude> }>;

function dayDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

function categoryOf(category: { id: string; name: string } | null) {
  return category ? { id: category.id, name: category.name, tier: ticketTierFromCategory(category.name) } : null;
}

@Injectable()
export class ParticipantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
    private readonly tokens: TicketTokenService,
  ) {}

  /** Condição de pedidos do participante neste evento (selo de negociação). */
  private negotiationWhere(eventId: string, state: NonNullable<ListParticipantsQuery['negotiation']>): Prisma.CustomerWhereInput {
    const inEvent = (statuses: readonly string[]) => ({ eventId, status: { in: [...statuses] as never[] } });
    const paid = inEvent(PAID_STATUSES);
    const closed = inEvent(CLOSED_STATUSES);
    const open = inEvent(['OPEN']);
    if (state === 'PAID') return { orders: { some: paid } };
    if (state === 'CLOSED') return { orders: { some: closed }, NOT: { orders: { some: paid } } };
    if (state === 'OPEN') return { orders: { some: open }, NOT: { orders: { some: { OR: [paid, closed] } } } };
    return { NOT: { orders: { some: { OR: [paid, closed, open] } } } };
  }

  /** Busca: CPF completo/prefixo (3+ dígitos) ou nome/empresa (2+ letras). */
  private searchWhere(raw: string): Prisma.CustomerWhereInput {
    const text = normalizeSearchText(raw);
    const prefix = documentPrefixOf(raw);
    const or: Prisma.CustomerWhereInput[] = [];
    if (prefix) or.push({ document: { startsWith: prefix } });
    if (text.length >= 2 && /\p{L}/u.test(text)) {
      or.push({ nameSearch: { contains: text } }, { companySearch: { contains: text } });
    }
    // Termo curto demais (ex.: 1 letra): não casa com nada, em vez de listar tudo.
    return or.length ? { OR: or } : { id: { equals: '00000000-0000-0000-0000-000000000000' } };
  }

  async list(query: ListParticipantsQuery): Promise<ParticipantListResponse> {
    const event = await this.events.resolve();
    const day = this.events.today(event).date;
    const customerAnd: Prisma.CustomerWhereInput[] = [];
    if (query.q) customerAnd.push(this.searchWhere(query.q));
    if (query.negotiation) customerAnd.push(this.negotiationWhere(event.id, query.negotiation));

    const ticketWhere: Prisma.TicketWhereInput = {
      eventId: event.id,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(customerAnd.length ? { customer: { AND: customerAnd } } : {}),
    };

    // Participantes distintos (quem tem 2 ingressos conta uma vez), igual ao Scanner e ao Painel.
    const [activeToday] = await this.prisma.$queryRaw<{ total: number }[]>`
      SELECT COUNT(DISTINCT t.customer_id)::int AS total
      FROM ticket_validations v JOIN tickets t ON t.id = v.ticket_id
      WHERE v.event_id = ${event.id}::uuid AND v.event_day = ${dayDate(day)} AND v.outcome = 'APPROVED'`;
    const activeTodayCount = activeToday?.total ?? 0;

    let rows: TicketRow[];
    let total: number;
    const activeSince = new Map<string, Date>();
    const skip = (query.page - 1) * query.pageSize;

    if (query.scope === 'ACTIVE_TODAY') {
      const where: Prisma.TicketValidationWhereInput = {
        eventId: event.id,
        outcome: 'APPROVED',
        eventDay: dayDate(day),
        ticket: ticketWhere,
      };
      // Uma linha por participante: vale a primeira aprovação do dia (a mais antiga), ordenada da mais recente.
      const approvals = await this.prisma.ticketValidation.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, createdAt: true, ticketId: true, ticket: { select: { customerId: true } } },
      });
      const firstByCustomer = new Map<string, (typeof approvals)[number]>();
      for (const a of approvals) if (!firstByCustomer.has(a.ticket.customerId)) firstByCustomer.set(a.ticket.customerId, a);
      const unique = [...firstByCustomer.values()].sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || x.id.localeCompare(y.id));
      const pageRows = unique.slice(skip, skip + query.pageSize);
      const tickets = await this.prisma.ticket.findMany({
        where: { id: { in: pageRows.map((v) => v.ticketId) } },
        include: ticketInclude(event.id),
      });
      const byId = new Map(tickets.map((t) => [t.id, t]));
      total = unique.length;
      rows = [];
      for (const v of pageRows) {
        const ticket = byId.get(v.ticketId);
        if (!ticket) continue;
        activeSince.set(ticket.id, v.createdAt);
        rows.push(ticket);
      }
    } else {
      const where: Prisma.TicketWhereInput = { ...ticketWhere, status: { not: 'REVOKED' } };
      const [count, tickets] = await Promise.all([
        this.prisma.ticket.count({ where }),
        this.prisma.ticket.findMany({
          where,
          include: ticketInclude(event.id),
          orderBy: [{ customer: { nameSearch: 'asc' } }, { id: 'asc' }],
          skip,
          take: query.pageSize,
        }),
      ]);
      total = count;
      rows = tickets;
      const checked = await this.prisma.ticketValidation.findMany({
        where: { eventDay: dayDate(day), outcome: 'APPROVED', ticketId: { in: tickets.map((t) => t.id) } },
        select: { ticketId: true, createdAt: true },
      });
      for (const c of checked) activeSince.set(c.ticketId, c.createdAt);
    }

    const items = rows.map(
      (ticket): ParticipantListItem => ({
        customerId: ticket.customerId,
        ticketId: ticket.id,
        name: ticketHolderName(ticket),
        company: ticket.customer.company,
        jobTitle: ticket.customer.jobTitle,
        category: categoryOf(ticket.category),
        origin: ticket.origin,
        activeSince: activeSince.get(ticket.id)?.toISOString() ?? null,
        negotiation: toNegotiation(ticket.customer.orders),
      }),
    );
    return { ...buildPaginated(items, total, query.page, query.pageSize), activeTodayCount, eventDay: day };
  }

  async detail(customerId: string, event?: Event): Promise<ParticipantDetail> {
    const ev = event ?? (await this.events.resolve());
    const day = this.events.today(ev).date;
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      include: {
        phoneChangedBy: { select: { displayName: true } },
        tickets: {
          where: { eventId: ev.id },
          include: {
            category: { select: { id: true, name: true } },
            validations: { where: { outcome: 'APPROVED' }, select: { eventDay: true, createdAt: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        orders: {
          where: { eventId: ev.id },
          orderBy: { createdAt: 'desc' },
          select: {
            ...orderSelect,
            totalCents: true,
            closedAt: true,
            items: { select: { product: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });
    if (!customer) throw new AppException('NOT_FOUND', 404, 'Participante não encontrado.');

    const active = customer.tickets.find((t) => t.validations.some((v) => v.eventDay.toISOString().slice(0, 10) === day));
    const ticket = active ?? customer.tickets.find((t) => t.status !== 'REVOKED') ?? customer.tickets[0] ?? null;
    const today = active?.validations.find((v) => v.eventDay.toISOString().slice(0, 10) === day);
    const days = new Set<string>();
    for (const t of customer.tickets) for (const v of t.validations) days.add(v.eventDay.toISOString().slice(0, 10));

    const hasTicketData = customer.tickets.length > 0;
    const dataSource = customer.enrichedAt
      ? hasTicketData && customer.tickets.some((t) => t.source !== 'TYPEFORM')
        ? 'BOTH'
        : 'TYPEFORM'
      : ticket?.source === 'EDUZZ'
        ? 'EDUZZ'
        : 'SPREADSHEET';

    return {
      customerId: customer.id,
      ticketId: ticket?.id ?? null,
      name: displayName(customer),
      documentMasked: documentMasked(customer),
      documentType: customer.documentType,
      category: categoryOf(ticket?.category ?? null),
      origin: ticket?.origin ?? null,
      dataSource,
      activeSince: today?.createdAt.toISOString() ?? null,
      checkinDays: [...days].sort(),
      company: customer.company,
      jobTitle: customer.jobTitle,
      revenueRange: customer.revenueRange,
      employeeCount: customer.employeeCount,
      companyDocument: customer.companyDocument,
      email: customer.email,
      phone: customer.phone,
      phoneOriginal: customer.phoneOriginal,
      phoneChangedAt: customer.phoneChangedAt?.toISOString() ?? null,
      phoneChangedByDisplayName: customer.phoneChangedBy?.displayName ?? null,
      negotiation: toNegotiation(customer.orders),
      orders: customer.orders.map((order) => ({
        id: order.id,
        number: order.number,
        status: order.status,
        sellerDisplayName: order.seller?.displayName ?? null,
        productNames: order.items.map((item) => item.product.name),
        totalCents: order.totalCents,
        closedAt: order.closedAt?.toISOString() ?? null,
      })),
    };
  }

  /** "Ler crachá": QR Eduzz (código do ingresso) ou nativo CRD1; não faz check-in. */
  async lookupByQr(payload: string): Promise<ParticipantDetail> {
    const event = await this.events.resolve();
    const value = payload.trim();
    let ticket: { customerId: string } | null;
    if (looksLikeNativeQr(value)) {
      const token = parseNativeQr(value);
      ticket = token ? await this.prisma.ticket.findUnique({ where: { tokenHash: this.tokens.hashToken(token) }, select: { customerId: true } }) : null;
    } else {
      ticket = await this.prisma.ticket.findFirst({ where: { eventId: event.id, externalTicketId: value }, select: { customerId: true } });
    }
    if (!ticket) throw new AppException('NOT_FOUND', 404, 'Crachá não reconhecido. Busque pelo nome ou CPF.');
    return this.detail(ticket.customerId, event);
  }

  async updatePhone(customerId: string, phone: string | null, user: AuthUser, request: Request): Promise<ParticipantDetail> {
    if (!phone) throw new AppException('VALIDATION_ERROR', 400, 'Informe o WhatsApp com DDD.');
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, phone: true, phoneOriginal: true } });
    if (!customer) throw new AppException('NOT_FOUND', 404, 'Participante não encontrado.');
    if (customer.phone !== phone) {
      await this.prisma.$transaction(async (tx) => {
        await tx.customer.update({
          where: { id: customerId },
          data: {
            phone,
            phoneOriginal: customer.phoneOriginal ?? customer.phone ?? phone,
            phoneChangedById: user.id,
            phoneChangedAt: new Date(),
          },
        });
        await this.audit.record(
          {
            action: 'customer.phone_changed',
            outcome: 'SUCCESS',
            actor: { userId: user.id, roles: user.roles, label: user.name },
            entityType: 'customer',
            entityId: customerId,
            metadata: { previousLast4: customer.phone?.slice(-4) ?? null, newLast4: phone.slice(-4) },
            request,
          },
          tx,
        );
      });
    }
    return this.detail(customerId);
  }

  async revealDocument(customerId: string, user: AuthUser, request: Request): Promise<RevealParticipantDocumentResponse> {
    const customer = await this.prisma.customer.findUnique({ where: { id: customerId }, select: { document: true, documentType: true } });
    if (!customer) throw new AppException('NOT_FOUND', 404, 'Participante não encontrado.');
    await this.audit.record({
      action: 'customer.document_revealed',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.name },
      entityType: 'customer',
      entityId: customerId,
      metadata: { via: 'participants' },
      request,
    });
    return { document: formatDocument(customer.document), documentType: customer.documentType };
  }
}
