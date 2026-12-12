import { Prisma } from '../../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

/** Total pago da janela da meta (mesma regra do GoalService), ignorando os pedidos informados. */
export async function paidTotal(
  tx: Tx,
  event: { id: string; timezone: string; goalWindowStart: Date | null; goalWindowEnd: Date | null },
  excludeOrderIds: string[],
): Promise<number> {
  const day = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
  const [start, end] = [day(event.goalWindowStart), day(event.goalWindowEnd)];
  const rows = await tx.$queryRaw<{ paid: bigint | null }[]>(Prisma.sql`
    SELECT COALESCE(SUM(o.total_cents - o.refunded_cents), 0)::bigint AS paid
      FROM orders o
     WHERE o.event_id = ${event.id}::uuid
       AND o.status IN ('PAID', 'CONTRACT_SIGNED')
       AND o.paid_at IS NOT NULL
       AND NOT (o.id = ANY(${excludeOrderIds}::uuid[]))
       AND (${start}::date IS NULL OR (o.paid_at AT TIME ZONE ${event.timezone})::date >= ${start}::date)
       AND (${end}::date IS NULL OR (o.paid_at AT TIME ZONE ${event.timezone})::date <= ${end}::date)`);
  return Number(rows[0]?.paid ?? 0);
}
