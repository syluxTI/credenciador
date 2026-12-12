import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  classifySearchTerm,
  CUSTOMER_SEARCH_LIMIT,
  CUSTOMER_SEARCH_MIN_LENGTH,
  normalizeSearchText,
  type DoorCustomerListQuery,
  type DoorCustomerListResponse,
  type DoorTicket,
  type CustomerSearchQuery,
  type CustomerSearchResponse,
  type ListValidationsQuery,
  type ValidationListItem,
  type ValidationListResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { displayName, documentMasked, ticketHolderName } from '../../core/customer-view.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService, eventToday } from '../events/events.service.js';

const SEARCH_RATE = { limit: 60, windowSeconds: 60, blockSeconds: 0 } as const;

export const validationInclude = {
  ticket: {
    select: {
      id: true,
      holderName: true,
      category: { select: { name: true } },
      customer: { select: { id: true, name: true, document: true, documentType: true } },
    },
  },
  validatedBy: { select: { id: true, name: true } },
} satisfies Prisma.TicketValidationInclude;
type ValidationRow = Prisma.TicketValidationGetPayload<{ include: typeof validationInclude }>;

export function toListItem(row: ValidationRow): ValidationListItem {
  return {
    id: row.id,
    outcome: row.outcome,
    method: row.method,
    createdAt: row.createdAt.toISOString(),
    eventDay: row.eventDay.toISOString().slice(0, 10),
    entryPoint: row.entryPoint,
    ticket: { id: row.ticket.id, category: row.ticket.category?.name ?? null },
    customer: {
      id: row.ticket.customer.id,
      name: ticketHolderName(row.ticket),
      documentMasked: documentMasked(row.ticket.customer),
      documentType: row.ticket.customer.documentType,
    },
    validatedBy: { id: row.validatedBy.id, name: row.validatedBy.name },
  };
}

/** Seleção dos ingressos como a porta os vê (com o check-in aprovado de HOJE, se houver). */
export function doorTicketSelect(today: Date) {
  return {
    id: true,
    status: true,
    source: true,
    externalTicketId: true,
    externalOrderId: true,
    holderName: true,
    validatedAt: true,
    categoryId: true,
    area: true,
    category: { select: { name: true } },
    // Check-in por dia: só a aprovação de HOJE conta como "já presente".
    validations: {
      where: { outcome: 'APPROVED', eventDay: today },
      take: 1,
      select: { createdAt: true, validatedBy: { select: { name: true } } },
    },
  } satisfies Prisma.TicketSelect;
}
export type DoorTicketRow = Prisma.TicketGetPayload<{ select: ReturnType<typeof doorTicketSelect> }>;

/** Ingresso no formato da busca da porta. O nº do pedido só vai para ADMIN. */
export function toDoorTicket(ticket: DoorTicketRow, user: AuthUser): DoorTicket {
  return {
    id: ticket.id,
    // VALIDATED em dia anterior volta a PENDING hoje: a tela decide por `validatedAt` (presente hoje).
    status: ticket.status === 'VALIDATED' && !ticket.validations[0] ? 'PENDING' : ticket.status,
    category: ticket.category?.name ?? null,
    categoryId: ticket.categoryId,
    area: ticket.area,
    source: ticket.source,
    externalTicketId: ticket.externalTicketId,
    holderName: ticket.holderName,
    // O número do pedido é "dado da compra" do primeiro acesso (docs/04 §2.1): o credenciador não o recebe.
    externalOrderId: user.roles.includes('ADMIN') ? ticket.externalOrderId : null,
    validatedAt: ticket.validations[0]?.createdAt.toISOString() ?? null,
    validatedByName: ticket.validations[0]?.validatedBy.name ?? null,
  };
}

/** Consultas da porta: busca de clientes, histórico e painel do credenciador. */
@Injectable()
export class DoorQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
    private readonly rateLimit: RateLimitService,
  ) {}

  /** Busca da porta (docs/04 §8.7): documento completo, código de origem/pedido (exatos) ou nome (contém, sem acento). */
  async searchCustomers(query: CustomerSearchQuery, user: AuthUser, request: Request): Promise<CustomerSearchResponse> {
    const limit = await this.rateLimit.consume(this.rateLimit.key('door:search', user.id), SEARCH_RATE);
    if (!limit.allowed) {
      throw new AppException('RATE_LIMITED', 429, 'Muitas buscas em pouco tempo. Aguarde um instante.', {
        retryAfterSeconds: Math.max(1, limit.retryAfterSeconds),
      });
    }
    const event = await this.events.resolve(query.eventId);
    const today = new Date(`${eventToday(event).date}T00:00:00.000Z`);
    const term = classifySearchTerm(query.q);

    const inEvent: Prisma.TicketWhereInput = { eventId: event.id };
    let where: Prisma.CustomerWhereInput | null = null;
    if (term.kind === 'document') {
      where = { document: term.document, tickets: { some: inEvent } };
    } else if (term.kind === 'code') {
      const byCode: Prisma.TicketWhereInput = {
        eventId: event.id,
        OR: [{ externalTicketId: term.code }, { externalOrderId: term.code }],
      };
      where = {
        OR: [
          { tickets: { some: byCode } },
          ...(term.name
            ? [
                { nameSearch: { contains: term.name }, tickets: { some: inEvent } },
                { tickets: { some: { ...inEvent, holderNameSearch: { contains: term.name } } } },
              ]
            : []),
        ],
      };
    } else if (term.kind === 'name') {
      where = {
        OR: [
          { nameSearch: { contains: term.name }, tickets: { some: inEvent } },
          { tickets: { some: { ...inEvent, holderNameSearch: { contains: term.name } } } },
        ],
      };
    }

    let items: CustomerSearchResponse['items'] = [];
    let truncated = false;
    if (where) {
      const rows = await this.prisma.customer.findMany({
        where,
        orderBy: [{ nameSearch: 'asc' }, { id: 'asc' }],
        take: CUSTOMER_SEARCH_LIMIT + 1,
        select: {
          id: true,
          name: true,
          document: true,
          documentType: true,
          company: true,
          tickets: {
            where: inEvent,
            orderBy: { createdAt: 'asc' },
            select: doorTicketSelect(today),
          },
        },
      });
      truncated = rows.length > CUSTOMER_SEARCH_LIMIT;
      items = rows.slice(0, CUSTOMER_SEARCH_LIMIT).map((row) => ({
        id: row.id,
        name: displayName(row),
        documentMasked: documentMasked(row),
        documentType: row.documentType,
        company: row.company,
        tickets: row.tickets.map((ticket) => toDoorTicket(ticket, user)),
      }));
    }
    // O termo digitado nunca vai para a auditoria (pode ser documento ou nome).
    await this.audit.record({
      action: 'ticket.validation.lookup',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.name },
      eventId: event.id,
      metadata: { kind: term.kind, results: items.length },
      request,
    });
    return { items, truncated };
  }

  /**
   * Lista de clientes do credenciador: paginada por nome, só quem tem ingresso no evento em operação. Com termo, vale
   * o mesmo limite e a mesma auditoria da busca da porta (o documento exato não pode virar consulta livre de CPF).
   */
  async listCustomers(query: DoorCustomerListQuery, user: AuthUser, request: Request): Promise<DoorCustomerListResponse> {
    if (query.q !== undefined) {
      const limit = await this.rateLimit.consume(this.rateLimit.key('door:search', user.id), SEARCH_RATE);
      if (!limit.allowed) {
        throw new AppException('RATE_LIMITED', 429, 'Muitas buscas em pouco tempo. Aguarde um instante.', {
          retryAfterSeconds: Math.max(1, limit.retryAfterSeconds),
        });
      }
    }
    const event = await this.events.resolve();
    const today = new Date(`${eventToday(event).date}T00:00:00.000Z`);
    const inEvent: Prisma.TicketWhereInput = { eventId: event.id };
    const present: Prisma.TicketWhereInput = {
      eventId: event.id,
      validations: { some: { outcome: 'APPROVED', eventDay: today } },
    };
    const and: Prisma.CustomerWhereInput[] = [{ tickets: { some: inEvent } }];
    if (query.q !== undefined) {
      const term = classifySearchTerm(query.q);
      if (term.kind === 'document') {
        and.push({ document: term.document });
      } else {
        const name = normalizeSearchText(query.q);
        if (name.length < CUSTOMER_SEARCH_MIN_LENGTH) {
          throw new AppException('VALIDATION_ERROR', 422, 'Digite ao menos 2 caracteres.', {
            details: [{ path: 'q', message: 'Digite ao menos 2 caracteres' }],
          });
        }
        and.push({
          OR: [
            { nameSearch: { contains: name } },
            { companySearch: { contains: name } },
            { tickets: { some: { ...inEvent, holderNameSearch: { contains: name } } } },
          ],
        });
      }
    }
    if (query.presence === 'PRESENT_TODAY') and.push({ tickets: { some: present } });
    if (query.presence === 'NOT_PRESENT_TODAY') and.push({ tickets: { none: present } });
    const where: Prisma.CustomerWhereInput = { AND: and };

    const [total, rows] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        orderBy: [{ nameSearch: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          name: true,
          document: true,
          documentType: true,
          company: true,
          tickets: { where: inEvent, orderBy: { createdAt: 'asc' }, select: doorTicketSelect(today) },
        },
      }),
    ]);
    const items = rows.map((row) => ({
      id: row.id,
      name: displayName(row),
      documentMasked: documentMasked(row),
      documentType: row.documentType,
      company: row.company,
      tickets: row.tickets.map((ticket) => toDoorTicket(ticket, user)),
    }));
    if (query.q !== undefined) {
      // O termo digitado nunca vai para a auditoria (pode ser documento ou nome).
      await this.audit.record({
        action: 'ticket.validation.lookup',
        outcome: 'SUCCESS',
        actor: { userId: user.id, roles: user.roles, label: user.name },
        eventId: event.id,
        metadata: { kind: classifySearchTerm(query.q).kind, results: total, source: 'door-list' },
        request,
      });
    }
    return buildPaginated(items, total, query.page, query.pageSize);
  }

  /** Histórico: ADMIN vê tudo; CREDENTIALER sempre só o próprio (o filtro recebido é ignorado). */
  async listValidations(query: ListValidationsQuery, user: AuthUser): Promise<ValidationListResponse> {
    const event = await this.events.resolve(query.eventId);
    const and: Prisma.TicketValidationWhereInput[] = [];
    if (query.search) {
      const term = classifySearchTerm(query.search);
      if (term.kind === 'document') and.push({ ticket: { customer: { document: term.document } } });
      else if (term.kind === 'name') and.push({ ticket: { customer: { nameSearch: { contains: term.name } } } });
      else if (term.kind === 'code') {
        and.push({
          OR: [
            { ticket: { externalTicketId: term.code } },
            { ticket: { externalOrderId: term.code } },
            ...(term.name ? [{ ticket: { customer: { nameSearch: { contains: term.name } } } }] : []),
          ],
        });
      } else and.push({ id: { equals: '00000000-0000-0000-0000-000000000000' } });
    }
    const where: Prisma.TicketValidationWhereInput = {
      eventId: event.id,
      // ADMIN vê tudo (e pode filtrar por pessoa); quem só credencia vê apenas as próprias tentativas.
      ...(!user.roles.includes('ADMIN')
        ? { validatedById: user.id }
        : query.validatedById
          ? { validatedById: query.validatedById }
          : {}),
      ...(query.eventDay ? { eventDay: new Date(`${query.eventDay}T00:00:00.000Z`) } : {}),
      ...(query.outcome ? { outcome: query.outcome } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
      ...(and.length > 0 ? { AND: and } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.ticketValidation.findMany({
        where,
        include: validationInclude,
        orderBy: [{ createdAt: query.direction }, { id: query.direction }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.ticketValidation.count({ where }),
    ]);
    return buildPaginated(rows.map(toListItem), total, query.page, query.pageSize);
  }
}
