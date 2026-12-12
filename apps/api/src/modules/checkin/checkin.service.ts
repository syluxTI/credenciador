import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  normalizeSearchText,
  type CheckinCorrectionRequest,
  type CheckinCorrectionResponse,
  type CheckinIncident,
  type CheckinIncidentListResponse,
  type CheckinSummary,
  type CreateCheckinIncidentRequest,
  type ListCheckinIncidentsQuery,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { displayName, ticketHolderName } from '../../core/customer-view.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { toListItem, validationInclude } from '../door/door-query.service.js';
import { EventsService, eventToday, toPublicEvent } from '../events/events.service.js';

const RECENT_LIMIT = 10;
const dayDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

const incidentInclude = {
  customer: { select: { id: true, name: true, document: true } },
  reportedBy: { select: { id: true, name: true, displayName: true } },
} satisfies Prisma.CheckinIncidentInclude;
type IncidentRow = Prisma.CheckinIncidentGetPayload<{ include: typeof incidentInclude }>;

function toIncident(row: IncidentRow): CheckinIncident {
  return {
    id: row.id,
    kind: row.kind,
    eventDay: row.eventDay.toISOString().slice(0, 10),
    ticketId: row.ticketId,
    customer: row.customer ? { id: row.customer.id, name: displayName(row.customer) } : null,
    personName: row.personName,
    note: row.note,
    entryPoint: row.entryPoint,
    reportedBy: { id: row.reportedBy.id, displayName: row.reportedBy.displayName ?? row.reportedBy.name },
    createdAt: row.createdAt.toISOString(),
  };
}

/** Resumo da porta, ocorrências manuais e correção de cadastro no credenciamento (F4). */
@Injectable()
export class CheckinService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
  ) {}

  async summary(user: AuthUser): Promise<CheckinSummary> {
    const event = await this.events.resolve();
    const day = eventToday(event).date;
    const eventDay = dayDate(day);
    const approved: Prisma.TicketValidationWhereInput = { eventId: event.id, eventDay, outcome: 'APPROVED' };
    const [present, mine, recent, authorized] = await Promise.all([
      // "Presentes" = participantes (pessoas) distintos com check-in aprovado hoje.
      this.prisma.$queryRaw<{ total: number }[]>`
        SELECT COUNT(DISTINCT t.customer_id)::int AS total
        FROM ticket_validations v JOIN tickets t ON t.id = v.ticket_id
        WHERE v.event_id = ${event.id}::uuid AND v.event_day = ${eventDay} AND v.outcome = 'APPROVED'`,
      this.prisma.ticketValidation.count({ where: { ...approved, validatedById: user.id } }),
      this.prisma.ticketValidation.findMany({
        where: { eventId: event.id, validatedById: user.id },
        include: validationInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: RECENT_LIMIT,
      }),
      event.expectedAttendance === null
        ? this.prisma.ticket.count({ where: { eventId: event.id, status: { not: 'REVOKED' } } })
        : Promise.resolve(0),
    ]);
    return {
      event: toPublicEvent(event),
      eventDay: day,
      presentToday: present[0]?.total ?? 0,
      expected: event.expectedAttendance ?? authorized,
      myCheckinsToday: mine,
      recent: recent.map(toListItem),
      generatedAt: new Date().toISOString(),
    };
  }

  async createIncident(
    input: CreateCheckinIncidentRequest,
    user: AuthUser,
    request: Request,
  ): Promise<CheckinIncident> {
    const event = await this.events.resolve();
    const row = await this.prisma.checkinIncident.create({
      data: {
        eventId: event.id,
        eventDay: dayDate(eventToday(event).date),
        kind: 'NOT_IN_BASE',
        reportedById: user.id,
        personName: input.personName,
        note: input.note ?? null,
        entryPoint: input.entryPoint || null,
      },
      include: incidentInclude,
    });
    await this.audit.record({
      action: 'checkin.incident_recorded',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.name },
      entityType: 'checkin_incident',
      entityId: row.id,
      eventId: event.id,
      metadata: { kind: 'NOT_IN_BASE' },
      request,
    });
    return toIncident(row);
  }

  async listIncidents(query: ListCheckinIncidentsQuery): Promise<CheckinIncidentListResponse> {
    const event = await this.events.resolve(query.eventId);
    const where: Prisma.CheckinIncidentWhereInput = {
      eventId: event.id,
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.eventDay ? { eventDay: dayDate(query.eventDay) } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.checkinIncident.findMany({
        where,
        include: incidentInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.checkinIncident.count({ where }),
    ]);
    return buildPaginated(rows.map(toIncident), total, query.page, query.pageSize);
  }

  /** "Corrigir dados" depois do check-in: nome, e-mail, empresa e cargo (telefone e documento nunca). */
  async correct(input: CheckinCorrectionRequest, user: AuthUser, request: Request): Promise<CheckinCorrectionResponse> {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id: input.ticketId },
      select: {
        id: true,
        eventId: true,
        customerId: true,
        holderName: true,
        area: true,
        category: { select: { name: true } },
        customer: { select: { _count: { select: { tickets: true } } } },
      },
    });
    if (!ticket) throw new AppException('NOT_FOUND', 404, 'Ingresso não encontrado.');
    const area = input.area === undefined ? undefined : input.area.trim().replace(/\s+/g, ' ') || null;
    const category =
      input.categoryId == null
        ? null
        : await this.prisma.ticketCategory.findFirst({
            where: { id: input.categoryId, eventId: ticket.eventId },
            select: { id: true, name: true },
          });
    if (input.categoryId != null && !category) throw new AppException('NOT_FOUND', 404, 'Tipo de ingresso não encontrado.');
    const soleTicket = ticket.customer._count.tickets <= 1;
    const ticketData: Prisma.TicketUpdateInput = {};
    const event = await this.events.resolve(ticket.eventId);

    const data: Prisma.CustomerUpdateInput = {};
    const changed: string[] = [];
    if (input.name !== undefined) {
      ticketData.holderName = input.name;
      ticketData.holderNameSearch = normalizeSearchText(input.name);
      if (soleTicket) {
        data.name = input.name;
        data.nameSearch = normalizeSearchText(input.name);
      }
      changed.push('name');
    }
    if (input.email !== undefined) {
      ticketData.holderEmail = input.email;
      if (soleTicket) data.email = input.email;
      changed.push('email');
    }
    if (input.phone !== undefined) {
      data.phone = input.phone;
      changed.push('phone');
    }
    if (input.company !== undefined) {
      data.company = input.company || null;
      data.companySearch = input.company ? normalizeSearchText(input.company) : '';
      changed.push('company');
    }
    if (input.jobTitle !== undefined) {
      data.jobTitle = input.jobTitle || null;
      changed.push('jobTitle');
    }
    if (area !== undefined) {
      ticketData.area = area;
      changed.push('area');
    }
    if (input.categoryId !== undefined) {
      ticketData.category = category ? { connect: { id: category.id } } : { disconnect: true };
      changed.push('category');
    }

    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.update({ where: { id: ticket.customerId }, data });
      const updated = Object.keys(ticketData).length > 0
        ? await tx.ticket.update({ where: { id: ticket.id }, data: ticketData, select: { holderName: true } })
        : { holderName: ticket.holderName };
      const incident = await tx.checkinIncident.create({
        data: {
          eventId: event.id,
          eventDay: dayDate(eventToday(event).date),
          kind: 'DATA_CORRECTED',
          ticketId: ticket.id,
          customerId: customer.id,
          reportedById: user.id,
          note: input.note ?? null,
        },
      });
      // Só os nomes dos campos vão para a trilha (nada de dado pessoal).
      await this.audit.record(
        {
          action: 'checkin.data_corrected',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'customer',
          entityId: customer.id,
          eventId: event.id,
          metadata: {
            fields: changed,
            ticketId: ticket.id,
            ...(area !== undefined ? { areaBefore: ticket.area, areaAfter: area } : {}),
            ...(input.categoryId !== undefined
              ? { categoryBefore: ticket.category?.name ?? null, categoryAfter: category?.name ?? null }
              : {}),
          },
          request,
        },
        tx,
      );
      return {
        customerId: customer.id,
        name: ticketHolderName({ holderName: updated.holderName, customer }),
        company: customer.company,
        jobTitle: customer.jobTitle,
        incidentId: incident.id,
      };
    });
  }
}
