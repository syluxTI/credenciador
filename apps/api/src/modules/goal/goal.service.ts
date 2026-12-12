import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  fileUrl,
  formatBRLCompact,
  milestoneSegmentIndex,
  type CreateMilestoneRequest,
  type GoalStatus,
  type LastSale,
  type Milestone,
  type UpdateMilestoneRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { DomainEvents } from '../../core/domain-events/domain-events.service.js';
import { NotificationService } from '../../core/notifications/notification.service.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from '../events/events.service.js';

const dateOnly = (date: Date): string => date.toISOString().slice(0, 10);

/** Janela da meta em SQL: dia (no fuso do evento) de paid_at entre início e fim, inclusive. Nulos = sem limite. */
function windowFilter(start: string | null, end: string | null, timezone: string): Prisma.Sql {
  return Prisma.sql`o.paid_at IS NOT NULL
    AND (${start}::date IS NULL OR (o.paid_at AT TIME ZONE ${timezone})::date >= ${start}::date)
    AND (${end}::date IS NULL OR (o.paid_at AT TIME ZONE ${timezone})::date <= ${end}::date)`;
}

interface PaidTotals {
  paidCents: number;
  paidOrders: number;
  paidItems: number;
}

/**
 * Meta global (F12). Valor pago = Σ (total − estornos) dos pedidos PAID/CONTRACT_SIGNED com paid_at na janela do evento.
 * Os marcos (valor e prêmio) vêm do banco. Recalcula ao receber `sale.paid`/`goal.changed`, serializado por evento.
 */
@Injectable()
export class GoalService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GoalService.name);
  private unsubscribe: (() => void)[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
    private readonly domainEvents: DomainEvents,
    private readonly notifications: NotificationService,
    private readonly realtime: RealtimeService,
  ) {}

  onModuleInit(): void {
    const handler = ({ eventId }: { eventId: string }): Promise<void> => this.recalculate(eventId);
    this.unsubscribe = [this.domainEvents.on('sale.paid', handler), this.domainEvents.on('goal.changed', handler)];
  }

  onModuleDestroy(): void {
    for (const off of this.unsubscribe) off();
    this.unsubscribe = [];
  }

  /** Totais pagos da janela do evento. */
  private async paidTotals(
    eventId: string,
    start: string | null,
    end: string | null,
    timezone: string,
    tx: DbClient = this.prisma,
  ): Promise<PaidTotals> {
    const rows = await tx.$queryRaw<{ paid: bigint | null; orders: bigint; items: bigint | null }[]>(Prisma.sql`
      SELECT COALESCE(SUM(o.total_cents - o.refunded_cents), 0)::bigint AS paid,
             COUNT(*)::bigint AS orders,
             COALESCE(SUM((SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id)), 0)::bigint AS items
        FROM orders o
       WHERE o.event_id = ${eventId}::uuid
         AND o.status IN ('PAID', 'CONTRACT_SIGNED')
         AND ${windowFilter(start, end, timezone)}`);
    const row = rows[0];
    return {
      paidCents: Number(row?.paid ?? 0),
      paidOrders: Number(row?.orders ?? 0),
      paidItems: Number(row?.items ?? 0),
    };
  }

  async getStatus(eventId?: string | null): Promise<GoalStatus> {
    const event = await this.events.resolve(eventId);
    const start = event.goalWindowStart ? dateOnly(event.goalWindowStart) : null;
    const end = event.goalWindowEnd ? dateOnly(event.goalWindowEnd) : null;
    const [totals, rows, reference, pace, lastSale] = await Promise.all([
      this.paidTotals(event.id, start, end, event.timezone),
      this.prisma.goalMilestone.findMany({
        where: { eventId: event.id },
        orderBy: [{ amountCents: 'asc' }, { sortOrder: 'asc' }],
      }),
      event.goalReferenceProductId
        ? this.prisma.product.findUnique({ where: { id: event.goalReferenceProductId } })
        : Promise.resolve(null),
      this.pace(event.id, start, end, event.timezone),
      this.lastSale(event.id, start, end, event.timezone),
    ]);

    const maxCents = rows.length > 0 ? Math.max(...rows.map((row) => row.amountCents)) : 0;
    const milestones: Milestone[] = rows.map((row, index) => ({
      id: row.id,
      amountCents: row.amountCents,
      prize: row.prize,
      sortOrder: index,
      reachedAt: row.reachedAt?.toISOString() ?? null,
      segmentIndex: milestoneSegmentIndex(row.amountCents, maxCents),
    }));
    const next = rows.find((row) => row.amountCents > totals.paidCents) ?? null;
    const nextMilestone = next
      ? {
          id: next.id,
          amountCents: next.amountCents,
          prize: next.prize,
          remainingCents: next.amountCents - totals.paidCents,
        }
      : null;

    const unitCents = reference ? (reference.installmentPriceCents ?? reference.cashPriceCents) : 0;
    const referenceProduct =
      reference && unitCents > 0
        ? {
            id: reference.id,
            name: reference.name,
            logoKey: (reference.logoKey as 'vanguard' | 'iron' | null) ?? null,
            unitCents,
          }
        : null;

    return {
      eventId: event.id,
      windowStart: start,
      windowEnd: end,
      ...totals,
      targetCents: maxCents > 0 ? maxCents : null,
      milestones,
      nextMilestone,
      referenceProduct,
      remainingInReferenceUnits:
        referenceProduct && nextMilestone ? Math.ceil(nextMilestone.remainingCents / unitCents) : null,
      pace,
      projectionCents: await this.projection(event.timezone, end, totals.paidCents, pace.perHourCents),
      lastSale,
      updatedAt: new Date().toISOString(),
    };
  }

  /** Pago na última hora e média por hora das últimas 3 horas (dentro da janela). */
  private async pace(
    eventId: string,
    start: string | null,
    end: string | null,
    timezone: string,
  ): Promise<{ lastHourCents: number; perHourCents: number }> {
    const rows = await this.prisma.$queryRaw<{ last_hour: bigint; last_three: bigint }[]>(Prisma.sql`
      SELECT COALESCE(SUM(o.total_cents - o.refunded_cents) FILTER (WHERE o.paid_at > now() - interval '1 hour'), 0)::bigint AS last_hour,
             COALESCE(SUM(o.total_cents - o.refunded_cents) FILTER (WHERE o.paid_at > now() - interval '3 hours'), 0)::bigint AS last_three
        FROM orders o
       WHERE o.event_id = ${eventId}::uuid
         AND o.status IN ('PAID', 'CONTRACT_SIGNED')
         AND ${windowFilter(start, end, timezone)}`);
    return {
      lastHourCents: Number(rows[0]?.last_hour ?? 0),
      perHourCents: Math.round(Number(rows[0]?.last_three ?? 0) / 3),
    };
  }

  /** Projeção linear até o fim do último dia da janela (nulo sem janela). */
  private async projection(
    timezone: string,
    end: string | null,
    paidCents: number,
    perHourCents: number,
  ): Promise<number | null> {
    if (!end) return null;
    const rows = await this.prisma.$queryRaw<{ hours: number }[]>(Prisma.sql`
      SELECT GREATEST(0, EXTRACT(EPOCH FROM ((${end}::date + 1)::timestamp AT TIME ZONE ${timezone}) - now()) / 3600)::float8 AS hours`);
    const hours = Number(rows[0]?.hours ?? 0);
    return paidCents + Math.round(perHourCents * hours);
  }

  private async lastSale(
    eventId: string,
    start: string | null,
    end: string | null,
    timezone: string,
  ): Promise<LastSale | null> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT o.id FROM orders o
       WHERE o.event_id = ${eventId}::uuid
         AND o.status IN ('PAID', 'CONTRACT_SIGNED')
         AND ${windowFilter(start, end, timezone)}
       ORDER BY o.paid_at DESC LIMIT 1`);
    const id = rows[0]?.id;
    if (!id) return null;
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: {
        id: true,
        totalCents: true,
        paidAt: true,
        seller: { select: { displayName: true, photoFileId: true } },
        items: { orderBy: { createdAt: 'asc' }, select: { product: { select: { name: true } } } },
      },
    });
    if (!order?.paidAt) return null;
    const first = order.items[0]?.product.name ?? 'Produto';
    return {
      orderId: order.id,
      sellerDisplayName: order.seller?.displayName ?? null,
      sellerPhotoUrl: order.seller?.photoFileId ? fileUrl(order.seller.photoFileId) : null,
      productLabel: order.items.length > 1 ? `${first} + ${order.items.length - 1}` : first,
      totalCents: order.totalCents,
      paidAt: order.paidAt.toISOString(),
    };
  }

  /**
   * Recalcula a meta do evento: grava `reached_at` na primeira vez que o pago cruza cada marco (uma vez só, sob lock
   * por evento), avisa a equipe (MILESTONE) e publica meta:marco / meta:atualizada. Nunca lança.
   */
  async recalculate(eventId: string): Promise<void> {
    try {
      const event = await this.events.resolve(eventId);
      const start = event.goalWindowStart ? dateOnly(event.goalWindowStart) : null;
      const end = event.goalWindowEnd ? dateOnly(event.goalWindowEnd) : null;
      const crossed: { id: string; amountCents: number; prize: string; reachedAt: Date; noticeId: string }[] = [];
      let paidCents = 0;

      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`goal:${eventId}`}))`;
        paidCents = (await this.paidTotals(eventId, start, end, event.timezone, tx)).paidCents;
        const pending = await tx.goalMilestone.findMany({
          where: { eventId, reachedAt: null, amountCents: { lte: paidCents } },
          orderBy: { amountCents: 'asc' },
        });
        for (const milestone of pending) {
          const reachedAt = new Date();
          await tx.goalMilestone.update({
            where: { id: milestone.id },
            data: { reachedAt, reachedPaidCents: paidCents },
          });
          const notice = await this.notifications.notify(
            {
              eventId,
              kind: 'MILESTONE',
              body: this.milestoneText(milestone.amountCents, milestone.prize),
              metadata: { milestoneId: milestone.id },
              url: '/inicio',
            },
            tx,
          );
          await this.audit.record(
            {
              action: 'goal.milestone_reached',
              outcome: 'SUCCESS',
              entityType: 'goal_milestone',
              entityId: milestone.id,
              eventId,
              metadata: { amountCents: milestone.amountCents, paidCents },
            },
            tx,
          );
          crossed.push({
            id: milestone.id,
            amountCents: milestone.amountCents,
            prize: milestone.prize,
            reachedAt,
            noticeId: notice.id,
          });
        }
      });

      for (const milestone of crossed) {
        this.realtime.publish(
          'meta:marco',
          {
            milestoneId: milestone.id,
            amountCents: milestone.amountCents,
            prize: milestone.prize,
            reachedAt: milestone.reachedAt.toISOString(),
            text: this.milestoneText(milestone.amountCents, milestone.prize),
          },
          { all: true },
        );
        await this.notifications.deliver(milestone.noticeId);
      }
      // Publica SEMPRE: além do total, mudam quantidade, último vendedor, produto de referência e marcos.
      this.realtime.publish('meta:atualizada', { paidCents, updatedAt: new Date().toISOString() }, { all: true });
    } catch (error) {
      this.logger.error(`Falha ao recalcular a meta: ${error instanceof Error ? error.message : 'erro'}`);
    }
  }

  private milestoneText(amountCents: number, prize: string): string {
    return `Batemos ${formatBRLCompact(amountCents)}! ${prize} desbloqueado.`;
  }

  // ── CRUD de marcos (ADMIN) ────────────────────────────────────────────────

  private toMilestone(row: { id: string; amountCents: number; prize: string; sortOrder: number; reachedAt: Date | null }, max: number): Milestone {
    return {
      id: row.id,
      amountCents: row.amountCents,
      prize: row.prize,
      sortOrder: row.sortOrder,
      reachedAt: row.reachedAt?.toISOString() ?? null,
      segmentIndex: milestoneSegmentIndex(row.amountCents, max),
    };
  }

  private async maxCents(eventId: string): Promise<number> {
    const agg = await this.prisma.goalMilestone.aggregate({ where: { eventId }, _max: { amountCents: true } });
    return agg._max.amountCents ?? 0;
  }

  private rethrowDuplicate(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppException('CONFLICT', 409, 'Já existe um marco com este valor.');
    }
    throw error;
  }

  async createMilestone(body: CreateMilestoneRequest, user: AuthUser, request: Request): Promise<Milestone> {
    const event = await this.events.resolve();
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`goal:${event.id}`}))`;
        const created = await tx.goalMilestone.create({
          data: { eventId: event.id, amountCents: body.amountCents, prize: body.prize, sortOrder: body.sortOrder ?? 0 },
        });
        await this.audit.record(
          {
            action: 'goal.milestone_created',
            outcome: 'SUCCESS',
            actor: { userId: user.id, roles: user.roles, label: user.name },
            entityType: 'goal_milestone',
            entityId: created.id,
            eventId: event.id,
            metadata: { amountCents: created.amountCents },
            request,
          },
          tx,
        );
        return created;
      });
      await this.recalculate(event.id);
      return this.toMilestone(row, await this.maxCents(event.id));
    } catch (error) {
      return this.rethrowDuplicate(error);
    }
  }

  async updateMilestone(id: string, body: UpdateMilestoneRequest, user: AuthUser, request: Request): Promise<Milestone> {
    const existing = await this.prisma.goalMilestone.findUnique({ where: { id } });
    if (!existing) throw new AppException('NOT_FOUND', 404, 'Marco não encontrado.');
    try {
      const { row, current } = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`goal:${existing.eventId}`}))`;
        // Relê sob o lock: o recálculo pode ter marcado o marco como atingido nesse meio-tempo.
        const current = await tx.goalMilestone.findUnique({ where: { id } });
        if (!current) throw new AppException('NOT_FOUND', 404, 'Marco não encontrado.');
        if (current.reachedAt && body.amountCents !== undefined && body.amountCents !== current.amountCents) {
          throw new AppException('MILESTONE_REACHED', 409, 'Este marco já foi atingido: só o prêmio pode ser alterado.');
        }
        const updated = await tx.goalMilestone.update({
          where: { id },
          data: { amountCents: body.amountCents, prize: body.prize, sortOrder: body.sortOrder },
        });
        await this.audit.record(
          {
            action: 'goal.milestone_updated',
            outcome: 'SUCCESS',
            actor: { userId: user.id, roles: user.roles, label: user.name },
            entityType: 'goal_milestone',
            entityId: id,
            eventId: current.eventId,
            metadata: {
              before: { amountCents: current.amountCents, prize: current.prize },
              after: { amountCents: updated.amountCents, prize: updated.prize },
            },
            request,
          },
          tx,
        );
        return { row: updated, current };
      });
      await this.recalculate(current.eventId);
      return this.toMilestone(row, await this.maxCents(current.eventId));
    } catch (error) {
      return this.rethrowDuplicate(error);
    }
  }

  async deleteMilestone(id: string, user: AuthUser, request: Request): Promise<void> {
    const existing = await this.prisma.goalMilestone.findUnique({ where: { id } });
    if (!existing) throw new AppException('NOT_FOUND', 404, 'Marco não encontrado.');
    const current = existing;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`goal:${existing.eventId}`}))`;
      const fresh = await tx.goalMilestone.findUnique({ where: { id } });
      if (fresh?.reachedAt) {
        throw new AppException('MILESTONE_REACHED', 409, 'Este marco já foi atingido e não pode ser removido.');
      }
      await tx.goalMilestone.delete({ where: { id } });
      await this.audit.record(
        {
          action: 'goal.milestone_deleted',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'goal_milestone',
          entityId: id,
          eventId: current.eventId,
          metadata: { amountCents: current.amountCents },
          request,
        },
        tx,
      );
    });
  }
}
