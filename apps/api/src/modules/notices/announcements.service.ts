import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Announcement, AnnouncementListResponse, CreateAnnouncementRequest, Role } from '@credenciador/shared';
import { todayInTimezone } from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { AppConfig } from '../../config/app-config.js';
import { NotificationService } from '../../core/notifications/notification.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from '../events/events.service.js';
import { stringMetadata } from './notices.service.js';

const MAX_SCHEDULE_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 30_000;

/** Instante (UTC) em que o dia "AAAA-MM-DD" começa no fuso informado. */
export function zonedDayStart(day: string, timeZone: string): Date {
  const offsetAt = (instant: number): number => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(instant));
    const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    return asUtc - Math.floor(instant / 1000) * 1000;
  };
  const guess = Date.parse(`${day}T00:00:00Z`);
  let start = guess - offsetAt(guess);
  start = guess - offsetAt(start);
  return new Date(start);
}

type AnnouncementRow = Prisma.NoticeGetPayload<{
  include: { author: { select: { id: true; displayName: true } } };
}>;

@Injectable()
export class AnnouncementsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnnouncementsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    // Nos testes a varredura é chamada à mão (sweep()).
    if (this.config.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.sweep();
    }, SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  audienceCount(roles: readonly Role[]): Promise<number> {
    return this.prisma.user.count({
      where: { status: 'ACTIVE', ...(roles.length > 0 ? { roles: { hasSome: [...roles] } } : {}) },
    });
  }

  async create(input: CreateAnnouncementRequest, user: AuthUser, request: Request): Promise<Announcement> {
    const scheduledFor = input.scheduledFor ? new Date(input.scheduledFor) : null;
    if (scheduledFor) {
      const ahead = scheduledFor.getTime() - Date.now();
      if (Number.isNaN(ahead) || ahead < 30_000) {
        throw new AppException('VALIDATION_ERROR', 422, 'Escolha um horário no futuro.');
      }
      if (ahead > MAX_SCHEDULE_AHEAD_MS) {
        throw new AppException('VALIDATION_ERROR', 422, 'O agendamento pode ser de até 30 dias.');
      }
    }
    const event = await this.events.resolve();
    const recipientCount = await this.audienceCount(input.audienceRoles);
    const { id } = await this.notifications.notify({
      eventId: event.id,
      kind: 'ANNOUNCEMENT',
      body: input.body,
      title: user.displayName,
      audienceRoles: input.audienceRoles,
      authorId: user.id,
      metadata: { recipientCount: String(recipientCount) },
      scheduledFor,
    });
    await this.audit.record({
      action: 'announcement.created',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.displayName },
      entityType: 'notice',
      entityId: id,
      eventId: event.id,
      metadata: { audienceRoles: input.audienceRoles, scheduled: scheduledFor !== null, recipientCount },
      request,
    });
    return this.get(id);
  }

  async cancel(id: string, user: AuthUser, request: Request): Promise<Announcement> {
    const done = await this.prisma.notice.updateMany({
      where: { id, kind: 'ANNOUNCEMENT', sentAt: null, canceledAt: null },
      data: { canceledAt: new Date() },
    });
    if (done.count === 0) {
      const exists = await this.prisma.notice.findFirst({ where: { id, kind: 'ANNOUNCEMENT' }, select: { id: true } });
      if (!exists) throw new AppException('NOT_FOUND', 404, 'Comunicado não encontrado.');
      throw new AppException('CONFLICT', 409, 'Só dá para cancelar um comunicado agendado que ainda não foi enviado.');
    }
    await this.audit.record({
      action: 'announcement.canceled',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.displayName },
      entityType: 'notice',
      entityId: id,
      request,
    });
    return this.get(id);
  }

  async list(day: string | undefined): Promise<AnnouncementListResponse> {
    const event = await this.events.resolve();
    const date = day ?? todayInTimezone(event.timezone);
    const from = zonedDayStart(date, event.timezone);
    const to = new Date(from.getTime() + 24 * 60 * 60 * 1000);
    const rows = await this.prisma.notice.findMany({
      where: {
        kind: 'ANNOUNCEMENT',
        OR: [
          { sentAt: { gte: from, lt: to } },
          { sentAt: null, canceledAt: null },
          { sentAt: null, createdAt: { gte: from, lt: to } },
        ],
      },
      orderBy: [{ sentAt: 'desc' }, { createdAt: 'desc' }],
      include: { author: { select: { id: true, displayName: true } } },
      take: 200,
    });
    return { items: await this.toDtos(rows) };
  }

  private async get(id: string): Promise<Announcement> {
    const row = await this.prisma.notice.findFirst({
      where: { id, kind: 'ANNOUNCEMENT' },
      include: { author: { select: { id: true, displayName: true } } },
    });
    if (!row) throw new AppException('NOT_FOUND', 404, 'Comunicado não encontrado.');
    const [dto] = await this.toDtos([row]);
    return dto as Announcement;
  }

  private async toDtos(rows: AnnouncementRow[]): Promise<Announcement[]> {
    const counts = await this.prisma.noticeRead.groupBy({
      by: ['noticeId'],
      where: { noticeId: { in: rows.map((row) => row.id) } },
      _count: { _all: true },
    });
    const readCounts = new Map(counts.map((count) => [count.noticeId, count._count._all]));
    const pendingCounts = new Map<string, number>();
    return Promise.all(
      rows.map(async (row) => {
        const stored = stringMetadata(row.metadata)['recipientCount'];
        let recipientCount = stored === undefined ? null : Number(stored);
        if (recipientCount === null || row.sentAt === null) {
          const key = [...row.audienceRoles].sort().join(',');
          let current = pendingCounts.get(key);
          if (current === undefined) {
            current = await this.audienceCount(row.audienceRoles);
            pendingCounts.set(key, current);
          }
          recipientCount = current;
        }
        return {
          id: row.id,
          body: row.body,
          audienceRoles: row.audienceRoles,
          author: row.author ? { id: row.author.id, displayName: row.author.displayName } : null,
          scheduledFor: row.scheduledFor?.toISOString() ?? null,
          sentAt: row.sentAt?.toISOString() ?? null,
          canceledAt: row.canceledAt?.toISOString() ?? null,
          recipientCount,
          readCount: readCounts.get(row.id) ?? 0,
          createdAt: row.createdAt.toISOString(),
        };
      }),
    );
  }

  /** Envia os agendados vencidos. Trava as linhas (SKIP LOCKED) para réplicas não enviarem em dobro. */
  async sweep(): Promise<number> {
    try {
      const due = await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ id: string; audience_roles: string[] }>>(Prisma.sql`
          SELECT id, audience_roles::text[] AS audience_roles FROM notices
          WHERE kind = 'ANNOUNCEMENT' AND sent_at IS NULL AND canceled_at IS NULL AND scheduled_for <= now()
          ORDER BY scheduled_for
          LIMIT 20
          FOR UPDATE SKIP LOCKED`);
        for (const row of rows) {
          const count = await this.audienceCount(row.audience_roles as Role[]);
          await tx.$executeRaw(Prisma.sql`
            UPDATE notices SET sent_at = now(), metadata = metadata || ${JSON.stringify({ recipientCount: String(count) })}::jsonb
            WHERE id = ${row.id}::uuid`);
        }
        return rows.map((row) => row.id);
      });
      for (const id of due) await this.notifications.deliver(id);
      return due.length;
    } catch (error) {
      this.logger.error(`Falha na varredura de comunicados: ${error instanceof Error ? error.message : "erro"}`);
      return 0;
    }
  }
}
