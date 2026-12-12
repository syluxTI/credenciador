import { Injectable } from '@nestjs/common';
import {
  formatWeekdayDayMonth,
  type CreateScheduleItemRequest,
  type ScheduleItem,
  type ScheduleResponse,
  type UpdateScheduleItemRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import type { Event, ScheduleItem as ScheduleRow } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from '../events/events.service.js';

const dateOnly = (date: Date): string => date.toISOString().slice(0, 10);
const toDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** "HH:MM" no fuso informado. */
function timeInZone(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}

/** "Agora": início <= hora < fim (ou < início do próximo item do dia, sem fim). */
export function markNow(rows: ScheduleRow[], today: string, nowTime: string): Set<string> {
  const ids = new Set<string>();
  const todays = rows.filter((row) => dateOnly(row.day) === today);
  todays.forEach((row, index) => {
    const end = row.endTime ?? todays.slice(index + 1).find((next) => next.startTime > row.startTime)?.startTime;
    if (row.startTime <= nowTime && end !== undefined && nowTime < end) ids.add(row.id);
  });
  return ids;
}

@Injectable()
export class ScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
  ) {}

  async get(now: Date = new Date()): Promise<ScheduleResponse> {
    const event = await this.events.resolve();
    const [rows, categories] = await Promise.all([
      this.prisma.scheduleItem.findMany({
        where: { eventId: event.id },
        orderBy: [{ day: 'asc' }, { startTime: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.ticketCategory.findMany({ where: { eventId: event.id }, select: { name: true }, orderBy: { name: 'asc' } }),
    ]);
    const today = this.events.today(event, now).date;
    const nowIds = markNow(rows, today, timeInZone(event.timezone, now));
    const dates = [...new Set([...event.days.map(dateOnly), ...rows.map((row) => dateOnly(row.day))])].sort();
    return {
      eventName: event.name,
      info: {
        venue: event.venue,
        capacity: event.capacity,
        cashierLocation: event.cashierLocation,
        ticketTypes: categories.map((category) => category.name),
      },
      days: dates.map((date, index) => ({
        date,
        label: `Dia ${index + 1}`,
        weekdayLabel: formatWeekdayDayMonth(date),
        isToday: date === today,
        items: rows.filter((row) => dateOnly(row.day) === date).map((row) => this.toDto(row, nowIds.has(row.id))),
      })),
    };
  }

  async create(input: CreateScheduleItemRequest, user: AuthUser, request: Request): Promise<ScheduleItem> {
    const event = await this.events.resolve();
    this.assertDay(event, input.day);
    const row = await this.prisma.scheduleItem.create({
      data: {
        eventId: event.id,
        day: toDate(input.day),
        startTime: input.startTime,
        endTime: input.endTime ?? null,
        title: input.title,
        speaker: input.speaker ?? null,
        location: input.location ?? null,
        isHighlight: input.isHighlight,
        sortOrder: input.sortOrder,
      },
    });
    await this.audit.record({
      action: 'schedule.created',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.displayName },
      entityType: 'schedule_item',
      entityId: row.id,
      eventId: event.id,
      metadata: { title: row.title, day: input.day, startTime: row.startTime },
      request,
    });
    return this.toDto(row, false);
  }

  async update(id: string, input: UpdateScheduleItemRequest, user: AuthUser, request: Request): Promise<ScheduleItem> {
    const event = await this.events.resolve();
    const current = await this.find(id, event.id);
    if (input.day) this.assertDay(event, input.day);
    const startTime = input.startTime ?? current.startTime;
    const endTime = input.endTime === undefined ? current.endTime : input.endTime;
    if (endTime && endTime <= startTime) {
      throw new AppException('VALIDATION_ERROR', 422, 'O fim deve ser depois do início.');
    }
    const row = await this.prisma.scheduleItem.update({
      where: { id },
      data: {
        ...(input.day ? { day: toDate(input.day) } : {}),
        ...(input.startTime ? { startTime: input.startTime } : {}),
        ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
        ...(input.title ? { title: input.title } : {}),
        ...(input.speaker !== undefined ? { speaker: input.speaker } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
        ...(input.isHighlight !== undefined ? { isHighlight: input.isHighlight } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      },
    });
    await this.audit.record({
      action: 'schedule.updated',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.displayName },
      entityType: 'schedule_item',
      entityId: id,
      eventId: event.id,
      metadata: { fields: Object.keys(input) },
      request,
    });
    return this.toDto(row, false);
  }

  async remove(id: string, user: AuthUser, request: Request): Promise<void> {
    const event = await this.events.resolve();
    const current = await this.find(id, event.id);
    await this.prisma.scheduleItem.delete({ where: { id } });
    await this.audit.record({
      action: 'schedule.deleted',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.displayName },
      entityType: 'schedule_item',
      entityId: id,
      eventId: event.id,
      metadata: { title: current.title },
      request,
    });
  }

  /** Texto do cronograma para a Atena (sem dados pessoais). */
  async asText(event: Event): Promise<string> {
    const rows = await this.prisma.scheduleItem.findMany({
      where: { eventId: event.id },
      orderBy: [{ day: 'asc' }, { startTime: 'asc' }, { sortOrder: 'asc' }],
    });
    if (rows.length === 0) return 'Cronograma ainda não cadastrado.';
    return rows
      .map((row) =>
        [
          `${formatWeekdayDayMonth(dateOnly(row.day))} ${row.startTime}${row.endTime ? `-${row.endTime}` : ''}`,
          row.title,
          row.speaker ? `com ${row.speaker}` : '',
          row.location ? `em ${row.location}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
      )
      .join('\n');
  }

  private async find(id: string, eventId: string): Promise<ScheduleRow> {
    const row = await this.prisma.scheduleItem.findFirst({ where: { id, eventId } });
    if (!row) throw new AppException('NOT_FOUND', 404, 'Item do cronograma não encontrado.');
    return row;
  }

  private assertDay(event: Event, day: string): void {
    if (event.days.length > 0 && !event.days.map(dateOnly).includes(day)) {
      throw new AppException('VALIDATION_ERROR', 422, 'Escolha um dos dias do evento.');
    }
  }

  private toDto(row: ScheduleRow, isNow: boolean): ScheduleItem {
    return {
      id: row.id,
      day: dateOnly(row.day),
      startTime: row.startTime,
      endTime: row.endTime,
      title: row.title,
      speaker: row.speaker,
      location: row.location,
      isHighlight: row.isHighlight,
      sortOrder: row.sortOrder,
      isNow,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
