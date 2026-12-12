import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  formatDocument,
  normalizeKey,
  normalizeSearchText,
  ROLE_GROUPS,
  ticketTierFromCategory,
  type CreateAreaParticipantRequest,
  type CreateAreaParticipantResponse,
  type CreateCustomerAddress,
  type CreateCustomerRequest,
  type CreateCustomerResponse,
  type CustomerDetail,
  type CustomerListItem,
  type ListCustomersQuery,
  type Paginated,
  type RevealDocumentResponse,
  type TicketTier,
  type UpdateCustomerRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { getClientInfo } from '../../common/http/client-info.js';
import { displayName, documentMasked, ticketHolderName } from '../../core/customer-view.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import { TicketTokenService } from '../../core/ticket-token.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService, eventToday } from '../events/events.service.js';
import { documentPrefixOf } from '../tickets/tickets.service.js';
import { toValidationItem, validationInclude } from '../tickets/ticket-mappers.js';

const MAX_DETAIL_VALIDATIONS = 200;
const TIER_CATEGORY_NAMES: Record<TicketTier, string> = { VIP: 'VIP', GOLD: 'Gold', SILVER: 'Silver' };
const QUICK_CREATE_OPTIONAL_FIELDS = [
  'email',
  'phone',
  'company',
  'jobTitle',
  'revenueRange',
  'employeeCount',
  'companyDocument',
  'tier',
] as const;

export function compactAddress(address: CreateCustomerAddress | null | undefined): Record<string, string> | null {
  if (!address) return null;
  const entries = Object.entries(address).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '',
  );
  return entries.length === 0 ? null : Object.fromEntries(entries);
}

export function providedFields(input: CreateCustomerRequest): string[] {
  const fields: string[] = ['name', 'document'];
  for (const key of QUICK_CREATE_OPTIONAL_FIELDS) {
    if (input[key] !== undefined && input[key] !== null) fields.push(key);
  }
  if (compactAddress(input.address)) fields.push('address');
  return fields;
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
    private readonly tokens: TicketTokenService,
    private readonly realtime: RealtimeService,
  ) {}

  async list(query: ListCustomersQuery): Promise<Paginated<CustomerListItem>> {
    // Sem evento configurado a lista ainda funciona (contagens zeradas).
    const event = query.eventId ? await this.events.resolve(query.eventId) : await this.events.findDefault();
    const where: Prisma.CustomerWhereInput = {};
    const and: Prisma.CustomerWhereInput[] = [];

    if (query.search) {
      const raw = query.search.trim();
      const name = normalizeSearchText(raw);
      const prefix = documentPrefixOf(raw);
      and.push({
        OR: [
          ...(name.length >= 2 ? [{ nameSearch: { contains: name } }] : []),
          ...(prefix ? [{ document: { startsWith: prefix } }] : []),
          ...(raw.includes('@') || name.length >= 3
            ? [{ email: { contains: raw, mode: 'insensitive' as const } }]
            : []),
        ],
      });
    }
    if (query.ticketStatus || query.importId || query.eventId) {
      and.push({
        tickets: {
          some: {
            ...(event ? { eventId: event.id } : {}),
            ...(query.ticketStatus ? { status: query.ticketStatus } : {}),
            ...(query.importId ? { importId: query.importId } : {}),
          },
        },
      });
    }
    if (query.needsReview !== undefined) and.push({ needsReview: query.needsReview });
    if (and.length) where.AND = and;

    const dir = query.direction;
    const orderBy: Prisma.CustomerOrderByWithRelationInput[] =
      query.sort === 'createdAt' ? [{ createdAt: dir }, { id: 'asc' }] : [{ nameSearch: dir }, { id: 'asc' }];

    const [total, rows] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    const counts = new Map<string, { PENDING: number; VALIDATED: number; REVOKED: number }>();
    if (rows.length && event) {
      const grouped = await this.prisma.ticket.groupBy({
        by: ['customerId', 'status'],
        where: { eventId: event.id, customerId: { in: rows.map((r) => r.id) } },
        _count: { _all: true },
      });
      for (const g of grouped) {
        const entry = counts.get(g.customerId) ?? { PENDING: 0, VALIDATED: 0, REVOKED: 0 };
        entry[g.status] = g._count._all;
        counts.set(g.customerId, entry);
      }
    }

    const items = rows.map((c): CustomerListItem => {
      const n = counts.get(c.id) ?? { PENDING: 0, VALIDATED: 0, REVOKED: 0 };
      return {
        id: c.id,
        name: displayName(c),
        nameMissing: !c.name?.trim(),
        documentMasked: documentMasked(c),
        documentType: c.documentType,
        email: c.email,
        phone: c.phone,
        company: c.company,
        needsReview: c.needsReview,
        ticketCount: n.PENDING + n.VALIDATED + n.REVOKED,
        validatedCount: n.VALIDATED,
        pendingCount: n.PENDING,
        revokedCount: n.REVOKED,
        createdAt: c.createdAt.toISOString(),
      };
    });
    return buildPaginated(items, total, query.page, query.pageSize);
  }

  async detail(id: string): Promise<CustomerDetail> {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      include: {
        tickets: {
          orderBy: { createdAt: 'desc' },
          include: {
            category: { select: { name: true } },
            event: { select: { id: true, name: true } },
            validations: {
              where: { outcome: 'APPROVED' },
              orderBy: { createdAt: 'asc' },
              take: 1,
              select: { validatedBy: { select: { name: true } } },
            },
          },
        },
      },
    });
    if (!customer) throw new AppException('NOT_FOUND', 404, 'Cliente não encontrado.');
    const validations = await this.prisma.ticketValidation.findMany({
      where: { ticket: { customerId: id } },
      include: validationInclude,
      orderBy: { createdAt: 'desc' },
      take: MAX_DETAIL_VALIDATIONS,
    });
    return {
      id: customer.id,
      name: displayName(customer),
      nameMissing: !customer.name?.trim(),
      documentMasked: documentMasked(customer),
      documentType: customer.documentType,
      email: customer.email,
      phone: customer.phone,
      phoneOriginal: customer.phoneOriginal,
      company: customer.company,
      jobTitle: customer.jobTitle,
      revenueRange: customer.revenueRange,
      employeeCount: customer.employeeCount,
      companyDocument: customer.companyDocument,
      needsReview: customer.needsReview,
      reviewReason: customer.reviewReason,
      enrichedAt: customer.enrichedAt?.toISOString() ?? null,
      tickets: customer.tickets.map((t) => ({
        id: t.id,
        event: t.event,
        status: t.status,
        source: t.source,
        category: t.category?.name ?? null,
        externalOrderId: t.externalOrderId,
        externalTicketId: t.externalTicketId,
        digitalIssuedAt: t.digitalIssuedAt?.toISOString() ?? null,
        validatedAt: t.validatedAt?.toISOString() ?? null,
        validatedByName: t.validations[0]?.validatedBy.name ?? null,
        revokedAt: t.revokedAt?.toISOString() ?? null,
        revokedReason: t.revokedReason,
        importId: t.importId,
        createdAt: t.createdAt.toISOString(),
      })),
      validations: validations.map((v) => toValidationItem(v, customer)),
      createdAt: customer.createdAt.toISOString(),
      updatedAt: customer.updatedAt.toISOString(),
    };
  }

  async createAreaParticipant(
    input: CreateAreaParticipantRequest,
    user: AuthUser,
    request: Request,
  ): Promise<CreateAreaParticipantResponse> {
    const event = await this.events.resolve();
    const area = input.area.trim().replace(/\s+/g, ' ');
    return this.prisma.$transaction(async (tx) => {
      const existing = input.document
        ? await tx.customer.findUnique({ where: { document: input.document }, select: { id: true } })
        : null;
      let customerId: string;
      if (existing) {
        customerId = existing.id;
      } else {
        let document = input.document ?? '';
        if (!document) {
          for (let n = 1; ; n += 1) {
            const candidate = `99999${String(n).padStart(6, '0')}`;
            if (!(await tx.customer.findUnique({ where: { document: candidate }, select: { id: true } }))) {
              document = candidate;
              break;
            }
          }
        }
        const created = await tx.customer.create({
          data: {
            document,
            documentType: document.length === 14 ? 'CNPJ' : 'CPF',
            name: input.name,
            nameSearch: normalizeSearchText(input.name),
            email: input.email ?? null,
            phone: input.phone ?? null,
            phoneOriginal: input.phone ?? null,
            needsReview: !input.document,
          },
          select: { id: true },
        });
        customerId = created.id;
      }
      const ticket = await tx.ticket.create({
        data: {
          eventId: event.id,
          customerId,
          area,
          status: 'PENDING',
          source: 'MANUAL',
          origin: 'COURTESY',
          externalTicketId: `MIR-${randomBytes(5).toString('hex').toUpperCase()}`,
          holderName: input.name,
          holderNameSearch: normalizeSearchText(input.name),
          holderEmail: input.email ?? null,
        },
        select: { id: true },
      });
      await this.tokens.issueForNewTicket(tx, ticket.id);
      await this.audit.record(
        {
          action: 'ticket.created_at_door',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'ticket',
          entityId: ticket.id,
          eventId: event.id,
          metadata: { customerId, area, existingCustomer: existing !== null, withoutDocument: !input.document },
          request,
        },
        tx,
      );
      return { customerId, ticketId: ticket.id, existingCustomer: existing !== null };
    });
  }

  async create(input: CreateCustomerRequest, user: AuthUser, request: Request): Promise<CreateCustomerResponse> {
    const event = await this.events.resolve();
    const day = eventToday(event).date;
    const eventDay = new Date(`${day}T00:00:00.000Z`);
    const client = getClientInfo(request);
    const actor = { userId: user.id, roles: user.roles, label: user.name };
    const documentType = input.document.length === 14 ? 'CNPJ' : 'CPF';
    const address = compactAddress(input.address);
    const ticketInclude = {
      category: { select: { name: true } },
      customer: { select: { id: true, name: true } },
    } satisfies Prisma.TicketInclude;

    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findUnique({
        where: { document: input.document },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          phoneOriginal: true,
          company: true,
          jobTitle: true,
          revenueRange: true,
          employeeCount: true,
          companyDocument: true,
          address: true,
        },
      });

      let customerId: string;
      if (existing) {
        customerId = existing.id;
        const fill: Prisma.CustomerUpdateInput = {
          ...(!existing.name ? { name: input.name, nameSearch: normalizeSearchText(input.name) } : {}),
          ...(!existing.email && input.email ? { email: input.email } : {}),
          ...(!existing.phone && input.phone
            ? { phone: input.phone, ...(!existing.phoneOriginal ? { phoneOriginal: input.phone } : {}) }
            : {}),
          ...(!existing.company && input.company
            ? { company: input.company, companySearch: normalizeSearchText(input.company) }
            : {}),
          ...(!existing.jobTitle && input.jobTitle ? { jobTitle: input.jobTitle } : {}),
          ...(!existing.revenueRange && input.revenueRange ? { revenueRange: input.revenueRange } : {}),
          ...(!existing.employeeCount && input.employeeCount ? { employeeCount: input.employeeCount } : {}),
          ...(!existing.companyDocument && input.companyDocument ? { companyDocument: input.companyDocument } : {}),
          ...(!existing.address && address ? { address } : {}),
        };
        if (Object.keys(fill).length > 0) {
          await tx.customer.update({ where: { id: existing.id }, data: fill });
          await this.audit.record(
            {
              action: 'customer.updated',
              outcome: 'SUCCESS',
              actor,
              entityType: 'customer',
              entityId: existing.id,
              eventId: event.id,
              metadata: { fields: Object.keys(fill), quickCreate: true },
              request,
            },
            tx,
          );
        }
      } else {
        const created = await tx.customer.create({
          data: {
            document: input.document,
            documentType,
            name: input.name,
            nameSearch: normalizeSearchText(input.name),
            email: input.email ?? null,
            phone: input.phone ?? null,
            phoneOriginal: input.phone ?? null,
            company: input.company ?? null,
            companySearch: input.company ? normalizeSearchText(input.company) : '',
            jobTitle: input.jobTitle ?? null,
            revenueRange: input.revenueRange ?? null,
            employeeCount: input.employeeCount ?? null,
            companyDocument: input.companyDocument ?? null,
            ...(address ? { address } : {}),
          },
          select: { id: true },
        });
        customerId = created.id;
        await this.audit.record(
          {
            action: 'customer.created',
            outcome: 'SUCCESS',
            actor,
            entityType: 'customer',
            entityId: customerId,
            eventId: event.id,
            metadata: { fields: providedFields(input) },
            request,
          },
          tx,
        );
      }

      let ticket = await tx.ticket.findFirst({
        where: { eventId: event.id, customerId, status: { not: 'REVOKED' } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: ticketInclude,
      });
      if (!ticket) {
        let categoryId: string | null = null;
        if (input.tier) {
          const tierName = TIER_CATEGORY_NAMES[input.tier];
          const nameKey = normalizeKey(tierName).slice(0, 80);
          const category = await tx.ticketCategory.upsert({
            where: { eventId_nameKey: { eventId: event.id, nameKey } },
            create: { eventId: event.id, name: tierName, nameKey },
            update: {},
            select: { id: true },
          });
          categoryId = category.id;
        }
        ticket = await tx.ticket.create({
          data: {
            eventId: event.id,
            customerId,
            categoryId,
            status: 'PENDING',
            source: 'MANUAL',
            origin: 'SALE',
            holderName: input.name,
            holderNameSearch: normalizeSearchText(input.name),
            holderEmail: input.email ?? null,
          },
          include: ticketInclude,
        });
        await this.tokens.issueForNewTicket(tx, ticket.id);
        await this.audit.record(
          {
            action: 'ticket.created_at_door',
            outcome: 'SUCCESS',
            actor,
            entityType: 'ticket',
            entityId: ticket.id,
            eventId: event.id,
            metadata: { customerId, tier: input.tier ?? null, existingCustomer: existing !== null, quickCreate: true },
            request,
          },
          tx,
        );
      }

      let checkedIn = false;
      let presentToday = 0;
      let checkedInAt = new Date();
      if (input.checkIn) {
        const already = await tx.ticketValidation.findFirst({
          where: { ticketId: ticket.id, eventDay, outcome: 'APPROVED' },
          select: { id: true },
        });
        if (!already) {
          const approved = await tx.ticketValidation.create({
            data: {
              ticketId: ticket.id,
              eventId: event.id,
              eventDay,
              validatedById: user.id,
              outcome: 'APPROVED',
              method: 'MANUAL_SEARCH',
              ip: client.ip,
              userAgent: client.userAgent,
            },
          });
          await tx.ticket.update({
            where: { id: ticket.id },
            data: { status: 'VALIDATED', validatedAt: ticket.validatedAt ?? approved.createdAt },
          });
          await this.audit.record(
            {
              action: 'ticket.validation.approved',
              outcome: 'SUCCESS',
              actor,
              entityType: 'ticket',
              entityId: ticket.id,
              eventId: event.id,
              metadata: { method: 'MANUAL_SEARCH', ticketId: ticket.id, eventDay: day, quickCreate: true },
              request,
            },
            tx,
          );
          presentToday = await tx.ticketValidation.count({
            where: { eventId: event.id, eventDay, outcome: 'APPROVED' },
          });
          checkedIn = true;
          checkedInAt = approved.createdAt;
        }
      }

      return { customerId, ticket, existingCustomer: existing !== null, checkedIn, presentToday, checkedInAt };
    });

    if (result.checkedIn) {
      this.realtime.publish(
        'checkin:novo',
        {
          eventDay: day,
          ticketId: result.ticket.id,
          customerId: result.customerId,
          name: ticketHolderName(result.ticket),
          category: result.ticket.category?.name ?? null,
          tier: ticketTierFromCategory(result.ticket.category?.name),
          at: result.checkedInAt.toISOString(),
          presentToday: result.presentToday,
        },
        { roles: [...ROLE_GROUPS.CLIENT_DESK, ...ROLE_GROUPS.CHECKIN] },
      );
    }
    return {
      customerId: result.customerId,
      ticketId: result.ticket.id,
      existingCustomer: result.existingCustomer,
      checkedIn: result.checkedIn,
    };
  }

  /** Correção de contato. O documento nunca muda; o e-mail novo acompanha a conta vinculada. */
  async update(id: string, input: UpdateCustomerRequest, user: AuthUser, request: Request): Promise<CustomerDetail> {
    const current = await this.prisma.customer.findUnique({
      where: { id },
      select: { id: true, nameSearch: true, _count: { select: { tickets: true } } },
    });
    if (!current) throw new AppException('NOT_FOUND', 404, 'Cliente não encontrado.');

    const changed = Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);

    await this.prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name, nameSearch: normalizeSearchText(input.name) } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.company !== undefined ? { company: input.company, companySearch: normalizeSearchText(input.company ?? '') } : {}),
          ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
          ...(input.revenueRange !== undefined ? { revenueRange: input.revenueRange } : {}),
          ...(input.employeeCount !== undefined ? { employeeCount: input.employeeCount } : {}),
          ...(input.companyDocument !== undefined ? { companyDocument: input.companyDocument } : {}),
          ...(input.needsReview === false ? { needsReview: false, reviewReason: null } : {}),
        },
      });
      const renamed =
        input.name !== undefined
          ? await tx.ticket.updateMany({
              where: {
                customerId: id,
                holderName: { not: null },
                ...(current._count.tickets > 1 ? { holderNameSearch: current.nameSearch } : {}),
              },
              data: { holderName: input.name, holderNameSearch: normalizeSearchText(input.name) },
            })
          : { count: 0 };
      await this.audit.record(
        {
          action: 'customer.updated',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'customer',
          entityId: id,
          // Só os nomes dos campos: nunca os valores pessoais.
          metadata: { fields: changed, ticketsRenamed: renamed.count },
          request,
        },
        tx,
      );
    });
    return this.detail(id);
  }

  /** Documento completo formatado — ação explícita e auditada. */
  async revealDocument(id: string, user: AuthUser, request: Request): Promise<RevealDocumentResponse> {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      select: { document: true, documentType: true },
    });
    if (!customer) throw new AppException('NOT_FOUND', 404, 'Cliente não encontrado.');
    await this.audit.record({
      action: 'customer.document_revealed',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.name },
      entityType: 'customer',
      entityId: id,
      request,
    });
    return { document: formatDocument(customer.document), documentType: customer.documentType };
  }
}
