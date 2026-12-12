import { productLogoUrl } from '../files/product-logo-url.js';
import { Injectable } from '@nestjs/common';
import {
  addDays,
  fileUrl,
  resolvePeriodRange,
  type MySales,
  type MySalesQuery,
  type Ranking,
  type RankingEntry,
  type RankingQuery,
  type ReportPeriod,
  type SalesSeriesPoint,
} from '@credenciador/shared';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { EventsService } from '../events/events.service.js';

const dateOnly = (date: Date): string => date.toISOString().slice(0, 10);

/** Filtro por dia (no fuso do evento) de uma coluna de data; limites nulos = sem limite. */
function dayFilter(column: Prisma.Sql, from: string | null, to: string | null, timezone: string): Prisma.Sql {
  return Prisma.sql`${column} IS NOT NULL
    AND (${from}::date IS NULL OR (${column} AT TIME ZONE ${timezone})::date >= ${from}::date)
    AND (${to}::date IS NULL OR (${column} AT TIME ZONE ${timezone})::date <= ${to}::date)`;
}

interface AggregateRow {
  seller_id: string;
  paid: bigint;
  items: bigint;
  orders: bigint;
  last_paid: Date;
}

/** Ranking (base PAGA, com tag) e Minhas vendas. */
@Injectable()
export class RankingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  async getRanking(query: RankingQuery, user: AuthUser, eventId?: string | null): Promise<Ranking> {
    const event = await this.events.resolve(eventId);
    const days = event.days.map(dateOnly);
    const range = resolvePeriodRange(query.period, days, event.goalWindowEnd ? dateOnly(event.goalWindowEnd) : null);
    const rows = await this.prisma.$queryRaw<AggregateRow[]>(Prisma.sql`
      SELECT o.seller_id,
             COALESCE(SUM(o.total_cents - o.refunded_cents), 0)::bigint AS paid,
             COALESCE(SUM((SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id)), 0)::bigint AS items,
             COUNT(*)::bigint AS orders,
             MAX(o.paid_at) AS last_paid
        FROM orders o
       WHERE o.event_id = ${event.id}::uuid
         AND o.status IN ('PAID', 'CONTRACT_SIGNED')
         AND o.seller_id IS NOT NULL
         AND ${dayFilter(Prisma.sql`o.paid_at`, range.from, range.to, event.timezone)}
       GROUP BY o.seller_id`);

    const sorted = rows
      .map((row) => ({
        userId: row.seller_id,
        paidCents: Number(row.paid),
        itemCount: Number(row.items),
        orderCount: Number(row.orders),
        lastPaid: row.last_paid.getTime(),
      }))
      .sort((a, b) => {
        const byValue = b.paidCents - a.paidCents;
        const byItems = b.itemCount - a.itemCount;
        const primary = query.sort === 'VALUE' ? byValue || byItems : byItems || byValue;
        return primary || a.lastPaid - b.lastPaid;
      });

    const users = await this.prisma.user.findMany({
      where: { id: { in: sorted.map((row) => row.userId) } },
      select: { id: true, displayName: true, photoFileId: true },
    });
    const byId = new Map(users.map((row) => [row.id, row]));
    const all: RankingEntry[] = sorted.map((row, index) => {
      const person = byId.get(row.userId);
      return {
        position: index + 1,
        userId: row.userId,
        displayName: person?.displayName ?? 'Equipe',
        photoUrl: person?.photoFileId ? fileUrl(person.photoFileId) : null,
        paidCents: row.paidCents,
        itemCount: row.itemCount,
        orderCount: row.orderCount,
        isMe: row.userId === user.id,
      };
    });

    const me = all.find((entry) => entry.isMe) ?? null;
    const leader = all[0] ?? null;
    const metric = (entry: RankingEntry): number => (query.sort === 'VALUE' ? entry.paidCents : entry.itemCount);
    return {
      period: query.period,
      sort: query.sort,
      entries: all.slice(0, query.limit),
      me,
      leader,
      gapToLeader: me && leader && me.userId !== leader.userId ? metric(leader) - metric(me) : null,
      generatedAt: new Date().toISOString(),
    };
  }

  async getMySales(query: MySalesQuery, user: AuthUser, eventId?: string | null): Promise<MySales> {
    const event = await this.events.resolve(eventId);
    const days = event.days.map(dateOnly);
    const windowEnd = event.goalWindowEnd ? dateOnly(event.goalWindowEnd) : null;
    const range = resolvePeriodRange(query.period, days, windowEnd);
    const tz = event.timezone;
    const me = user.id;

    const [soldRows, paidRows, productRows, orderRows, ranking] = await Promise.all([
      // "Vendido": minha tag, fechado no período, sem cancelados.
      this.prisma.$queryRaw<{ sold: bigint; items: bigint }[]>(Prisma.sql`
        SELECT COALESCE(SUM(o.total_cents - o.refunded_cents), 0)::bigint AS sold,
               COALESCE(SUM((SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id)), 0)::bigint AS items
          FROM orders o
         WHERE o.event_id = ${event.id}::uuid AND o.seller_id = ${me}::uuid
           AND o.status IN ('CLOSED', 'FORM_FILLED', 'PAID', 'CONTRACT_SIGNED')
           AND ${dayFilter(Prisma.sql`o.closed_at`, range.from, range.to, tz)}`),
      // "Pago": minha tag, pago no período.
      this.prisma.$queryRaw<{ paid: bigint; items: bigint }[]>(Prisma.sql`
        SELECT COALESCE(SUM(o.total_cents - o.refunded_cents), 0)::bigint AS paid,
               COALESCE(SUM((SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id)), 0)::bigint AS items
          FROM orders o
         WHERE o.event_id = ${event.id}::uuid AND o.seller_id = ${me}::uuid
           AND o.status IN ('PAID', 'CONTRACT_SIGNED')
           AND ${dayFilter(Prisma.sql`o.paid_at`, range.from, range.to, tz)}`),
      this.prisma.$queryRaw<{ product_id: string; name: string; logo_key: string | null; logo_file_id: string | null; logo_light_file_id: string | null; cnt: bigint; sold: bigint }[]>(
        Prisma.sql`
        SELECT p.id AS product_id, p.name, p.logo_key, p.logo_file_id, p.logo_light_file_id, COUNT(*)::bigint AS cnt, SUM(i.unit_price_cents)::bigint AS sold
          FROM orders o
          JOIN order_items i ON i.order_id = o.id
          JOIN products p ON p.id = i.product_id
         WHERE o.event_id = ${event.id}::uuid AND o.seller_id = ${me}::uuid
           AND o.status IN ('CLOSED', 'FORM_FILLED', 'PAID', 'CONTRACT_SIGNED')
           AND ${dayFilter(Prisma.sql`o.closed_at`, range.from, range.to, tz)}
         GROUP BY p.id, p.name, p.logo_key, p.logo_file_id, p.logo_light_file_id
         ORDER BY sold DESC`,
      ),
      this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT o.id FROM orders o
         WHERE o.event_id = ${event.id}::uuid AND o.seller_id = ${me}::uuid
           AND o.status IN ('CLOSED', 'FORM_FILLED', 'PAID', 'CONTRACT_SIGNED', 'CANCELED')
           AND ${dayFilter(Prisma.sql`o.closed_at`, range.from, range.to, tz)}
         ORDER BY o.closed_at DESC LIMIT 100`),
      this.getRanking({ period: query.period, sort: 'VALUE', limit: 1 }, user, event.id),
    ]);

    const orders = await this.prisma.order.findMany({
      where: { id: { in: orderRows.map((row) => row.id) } },
      select: {
        id: true,
        number: true,
        status: true,
        totalCents: true,
        closedAt: true,
        paidAt: true,
        customer: { select: { name: true } },
        items: { orderBy: { createdAt: 'asc' }, select: { product: { select: { name: true } } } },
      },
    });
    const orderById = new Map(orders.map((order) => [order.id, order]));

    return {
      period: query.period,
      soldCents: Number(soldRows[0]?.sold ?? 0),
      paidCents: Number(paidRows[0]?.paid ?? 0),
      soldItems: Number(soldRows[0]?.items ?? 0),
      paidItems: Number(paidRows[0]?.items ?? 0),
      rankingPosition: ranking.me?.position ?? null,
      series: await this.series(event.id, me, query.period, range, tz, days, windowEnd),
      products: productRows.map((row) => ({
        product: { id: row.product_id, name: row.name, logoKey: (row.logo_key as 'vanguard' | 'iron' | null) ?? null, logoUrl: row.logo_file_id ? productLogoUrl(row.logo_file_id) : null, logoLightUrl: row.logo_light_file_id ? productLogoUrl(row.logo_light_file_id) : null },
        count: Number(row.cnt),
        soldCents: Number(row.sold),
      })),
      orders: orderRows.flatMap((row) => {
        const order = orderById.get(row.id);
        if (!order) return [];
        return [
          {
            id: order.id,
            number: order.number,
            status: order.status,
            customerName: order.customer.name?.trim() || 'Cliente',
            itemsLabel: order.items.map((item) => item.product.name).join(' + '),
            totalCents: order.totalCents,
            closedAt: order.closedAt?.toISOString() ?? null,
            paidAt: order.paidAt?.toISOString() ?? null,
          },
        ];
      }),
      generatedAt: new Date().toISOString(),
    };
  }

  /** Dia (DAY1/DAY2): uma barra por hora; POST/ALL: uma barra por dia. A barra da hora/dia atual fica acesa. */
  private async series(
    eventId: string,
    userId: string,
    period: ReportPeriod,
    range: { from: string | null; to: string | null },
    tz: string,
    days: string[],
    windowEnd: string | null,
  ): Promise<SalesSeriesPoint[]> {
    const nowParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const part = (type: string): string => nowParts.find((p) => p.type === type)?.value ?? '';
    const today = `${part('year')}-${part('month')}-${part('day')}`;
    const currentHour = Number(part('hour')) % 24;

    if (period === 'DAY1' || period === 'DAY2') {
      const rows = await this.prisma.$queryRaw<{ hour: number; sold: bigint }[]>(Prisma.sql`
        SELECT EXTRACT(HOUR FROM o.closed_at AT TIME ZONE ${tz})::int AS hour,
               SUM(o.total_cents - o.refunded_cents)::bigint AS sold
          FROM orders o
         WHERE o.event_id = ${eventId}::uuid AND o.seller_id = ${userId}::uuid
           AND o.status IN ('CLOSED', 'FORM_FILLED', 'PAID', 'CONTRACT_SIGNED')
           AND ${dayFilter(Prisma.sql`o.closed_at`, range.from, range.to, tz)}
         GROUP BY 1`);
      const byHour = new Map(rows.map((row) => [row.hour, Number(row.sold)]));
      const isToday = range.from === today;
      let first = 8;
      let last = 19;
      for (const hour of byHour.keys()) {
        first = Math.min(first, hour);
        last = Math.max(last, hour);
      }
      if (isToday) {
        first = Math.min(first, currentHour);
        last = Math.max(last, currentHour);
      }
      return Array.from({ length: last - first + 1 }, (_, index) => {
        const hour = first + index;
        return {
          label: `${hour}h`,
          hour,
          date: null,
          soldCents: byHour.get(hour) ?? 0,
          isCurrent: isToday && hour === currentHour,
        };
      });
    }

    const rows = await this.prisma.$queryRaw<{ day: Date; sold: bigint }[]>(Prisma.sql`
      SELECT (o.closed_at AT TIME ZONE ${tz})::date AS day, SUM(o.total_cents - o.refunded_cents)::bigint AS sold
        FROM orders o
       WHERE o.event_id = ${eventId}::uuid AND o.seller_id = ${userId}::uuid
         AND o.status IN ('CLOSED', 'FORM_FILLED', 'PAID', 'CONTRACT_SIGNED')
         AND ${dayFilter(Prisma.sql`o.closed_at`, range.from, range.to, tz)}
       GROUP BY 1`);
    const byDay = new Map(rows.map((row) => [dateOnly(row.day), Number(row.sold)]));
    const lastEventDay = days[days.length - 1] ?? null;
    const start = period === 'POST' && lastEventDay ? addDays(lastEventDay, 1) : (days[0] ?? [...byDay.keys()].sort()[0]);
    const finish = windowEnd ?? lastEventDay ?? start;
    if (!start || !finish) return [];
    const points: SalesSeriesPoint[] = [];
    for (let day = start, guard = 0; day <= finish && guard < 31; day = addDays(day, 1), guard += 1) {
      points.push({
        label: `${day.slice(8, 10)}/${day.slice(5, 7)}`,
        hour: null,
        date: day,
        soldCents: byDay.get(day) ?? 0,
        isCurrent: day === today,
      });
    }
    return points;
  }
}
