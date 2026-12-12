import { Injectable } from '@nestjs/common';
import {
  eventDayIndex,
  ticketTierFromCategory,
  todayInTimezone,
  type Event as EventDto,
  type PublicEvent,
  type TicketCategory as TicketCategoryDto,
  type UpdateEventRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import type { Event } from '../../generated/prisma/client.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { DomainEvents } from '../../core/domain-events/domain-events.service.js';
import { AuditService } from '../audit/audit.service.js';

const dateOnly = (date: Date): string => date.toISOString().slice(0, 10);
const toDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** Dia do evento "hoje": data no fuso do evento, posição (0 = Dia 1) e se o evento está no ar. */
export interface EventToday {
  date: string;
  dayIndex: number | null;
  isLive: boolean;
}

export function eventToday(
  event: Pick<Event, 'timezone' | 'days' | 'status'>,
  now: Date = new Date(),
): EventToday {
  const date = todayInTimezone(event.timezone, now);
  const dayIndex = eventDayIndex(date, event.days.map(dateOnly));
  return { date, dayIndex, isLive: event.status === 'ACTIVE' && dayIndex !== null };
}

export function toPublicEvent(event: Event): PublicEvent {
  return {
    id: event.id,
    name: event.name,
    venue: event.venue,
    startsAt: event.startsAt?.toISOString() ?? null,
    endsAt: event.endsAt?.toISOString() ?? null,
    timezone: event.timezone,
    days: event.days.map(dateOnly),
  };
}

export function toEventDto(event: Event): EventDto {
  return {
    ...toPublicEvent(event),
    slug: event.slug,
    description: event.description,
    status: event.status,
    isDefault: event.isDefault,
    externalQrRequiresConfirmation: event.externalQrRequiresConfirmation,
    goalWindowStart: event.goalWindowStart ? dateOnly(event.goalWindowStart) : null,
    goalWindowEnd: event.goalWindowEnd ? dateOnly(event.goalWindowEnd) : null,
    capacity: event.capacity,
    expectedAttendance: event.expectedAttendance,
    cashierLocation: event.cashierLocation,
    goalReferenceProductId: event.goalReferenceProductId,
    today: eventToday(event),
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone });
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly domain: DomainEvents,
  ) {}

  /**
   * Evento em operação: o pedido (404 se não existir) ou, se omitido, o padrão.
   * Sem evento padrão → EVENT_NOT_CONFIGURED (409).
   */
  async resolve(eventId?: string | null, tx: DbClient = this.prisma): Promise<Event> {
    if (eventId) {
      const event = await tx.event.findUnique({ where: { id: eventId } });
      if (!event) throw new AppException('NOT_FOUND', 404, 'Evento não encontrado.');
      return event;
    }
    const event = await this.findDefault(tx);
    if (!event) {
      throw new AppException(
        'EVENT_NOT_CONFIGURED',
        409,
        'Nenhum evento está configurado. Procure o administrador.',
      );
    }
    return event;
  }

  /**
   * Exige evento ACTIVE (docs/04 §8.5/§8.10): só evento ativo aceita credenciamento e validação.
   * Rascunho ou arquivado → 409 EVENT_NOT_ACTIVE.
   */
  async requireActive(eventId?: string | null, tx: DbClient = this.prisma): Promise<Event> {
    const event = await this.resolve(eventId, tx);
    if (event.status !== 'ACTIVE') {
      throw new AppException(
        'EVENT_NOT_ACTIVE',
        409,
        'Este evento não está ativo. Procure o administrador.',
      );
    }
    return event;
  }

  /** Hoje no fuso do evento: `{ date, dayIndex, isLive }` (dia do evento, períodos, check-in por dia). */
  today(event: Pick<Event, 'timezone' | 'days' | 'status'>, now: Date = new Date()): EventToday {
    return eventToday(event, now);
  }

  findDefault(tx: DbClient = this.prisma): Promise<Event | null> {
    return tx.event.findFirst({ where: { isDefault: true } });
  }

  list(): Promise<Event[]> {
    return this.prisma.event.findMany({ orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] });
  }

  async update(id: string, input: UpdateEventRequest, actor: AuthUser, request: Request): Promise<Event> {
    const current = await this.resolve(id);
    // §8.10: o evento padrão é o que a operação usa e não pode ser arquivado/rascunhado enquanto for o padrão.
    // (Troca de padrão depende de rota ainda inexistente: ver PENDÊNCIAS do relatório.)
    if (current.isDefault && input.status !== undefined && input.status !== 'ACTIVE') {
      throw new AppException(
        'CONFLICT',
        409,
        'Este é o evento padrão da operação e precisa continuar ativo. Ele não pode ser arquivado nem voltar para rascunho.',
      );
    }
    if (input.timezone !== undefined && !isValidTimeZone(input.timezone)) {
      throw new AppException('VALIDATION_ERROR', 422, 'Dados inválidos.', {
        details: [
          { path: 'timezone', message: 'Fuso horário inválido (use um nome IANA, ex.: America/Sao_Paulo)' },
        ],
      });
    }
    const startsAt =
      input.startsAt === undefined ? current.startsAt : input.startsAt ? new Date(input.startsAt) : null;
    const endsAt = input.endsAt === undefined ? current.endsAt : input.endsAt ? new Date(input.endsAt) : null;
    if (startsAt && endsAt && endsAt < startsAt) {
      throw new AppException('VALIDATION_ERROR', 422, 'Dados inválidos.', {
        details: [{ path: 'endsAt', message: 'O término deve ser depois do início' }],
      });
    }

    const changed = Object.entries(input)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);

    const updated = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.event.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.venue !== undefined ? { venue: input.venue } : {}),
          ...(input.startsAt !== undefined ? { startsAt } : {}),
          ...(input.endsAt !== undefined ? { endsAt } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.externalQrRequiresConfirmation !== undefined
            ? { externalQrRequiresConfirmation: input.externalQrRequiresConfirmation }
            : {}),
          ...(input.days !== undefined ? { days: input.days.map(toDate) } : {}),
          ...(input.goalWindowStart !== undefined
            ? { goalWindowStart: input.goalWindowStart ? toDate(input.goalWindowStart) : null }
            : {}),
          ...(input.goalWindowEnd !== undefined
            ? { goalWindowEnd: input.goalWindowEnd ? toDate(input.goalWindowEnd) : null }
            : {}),
          ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
          ...(input.expectedAttendance !== undefined ? { expectedAttendance: input.expectedAttendance } : {}),
          ...(input.cashierLocation !== undefined ? { cashierLocation: input.cashierLocation } : {}),
          ...(input.goalReferenceProductId !== undefined
            ? { goalReferenceProductId: input.goalReferenceProductId }
            : {}),
        },
      });
      await this.audit.record(
        {
          action: 'event.updated',
          outcome: 'SUCCESS',
          actor: { userId: actor.id, roles: actor.roles, label: actor.name },
          entityType: 'event',
          entityId: id,
          eventId: id,
          metadata: { fields: changed },
          request,
        },
        tx,
      );
      return updated;
    });
    // Janela da meta, produto de referência etc.: a meta global recalcula e avisa as telas na hora.
    this.domain.emit('goal.changed', { eventId: id });
    return updated;
  }

  /** Categorias do evento com a quantidade de ingressos e os ativos hoje (check-in aprovado no dia). */
  async listCategories(eventId: string): Promise<TicketCategoryDto[]> {
    const event = await this.resolve(eventId);
    const today = toDate(eventToday(event).date);
    const [categories, counts, active] = await Promise.all([
      this.prisma.ticketCategory.findMany({ where: { eventId: event.id }, orderBy: { name: 'asc' } }),
      this.prisma.ticket.groupBy({
        by: ['categoryId'],
        where: { eventId: event.id },
        _count: { _all: true },
      }),
      this.prisma.ticket.groupBy({
        by: ['categoryId'],
        where: {
          eventId: event.id,
          validations: { some: { eventDay: today, outcome: 'APPROVED' } },
        },
        _count: { _all: true },
      }),
    ]);
    const byCategory = new Map(counts.map((row) => [row.categoryId, row._count._all]));
    const activeByCategory = new Map(active.map((row) => [row.categoryId, row._count._all]));
    return categories.map((category) => ({
      id: category.id,
      name: category.name,
      tier: ticketTierFromCategory(category.name),
      ticketCount: byCategory.get(category.id) ?? 0,
      activeTodayCount: activeByCategory.get(category.id) ?? 0,
    }));
  }
}
