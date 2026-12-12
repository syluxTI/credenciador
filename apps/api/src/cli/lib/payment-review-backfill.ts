import { paidTotal } from '../../modules/events/paid-total.js';
import type { CliContext } from '../context.js';

export interface PaymentReviewBackfillResult {
  dryRun: boolean;
  /** Pedidos devolvidos para aprovação (PAID e CONTRACT_SIGNED). */
  orders: { number: number; status: string; totalCents: number; paymentsCents: number }[];
  paidBeforeCents: number;
  paidAfterCents: number;
  /** Marcos acima do novo total: voltam a "não atingido" e serão anunciados de novo na aprovação. */
  milestonesReset: { amountCents: number }[];
}

const ACTOR = { label: 'CLI payment-review-backfill' } as const;

/**
 * Devolve as vendas já pagas do evento padrão para a aprovação do pagamento (regra nova: só soma na meta e no vendido
 * individual depois que o líder do vendedor ou um ADMIN aprova). Cada pedido PAID/CONTRACT_SIGNED vira PAYMENT_REVIEW
 * com paid_at = null e ganha uma aprovação PENDENTE (requestedBy = quem registrou o último pagamento; sem pagamento,
 * o vendedor ou quem criou). Na aprovação volta para PAID, ou CONTRACT_SIGNED se o contrato já foi assinado.
 * Marcos da meta acima do novo total voltam a "não atingido". Tudo numa transação e auditado.
 */
export async function backfillPaymentReview(
  ctx: Pick<CliContext, 'prisma' | 'audit'>,
  options: { dryRun: boolean },
): Promise<PaymentReviewBackfillResult> {
  const { prisma, audit } = ctx;
  return prisma.$transaction(
    async (tx) => {
      const event = await tx.event.findFirstOrThrow({ where: { isDefault: true } });
      const orders = await tx.order.findMany({
        where: { eventId: event.id, status: { in: ['PAID', 'CONTRACT_SIGNED'] } },
        include: { payments: { where: { rejectedAt: null }, orderBy: { createdAt: 'desc' } } },
        orderBy: { number: 'asc' },
      });
      const ids = orders.map((o) => o.id);
      const paidBeforeCents = await paidTotal(tx, event, []);
      const paidAfterCents = await paidTotal(tx, event, ids);
      const milestones = await tx.goalMilestone.findMany({
        where: { eventId: event.id, reachedAt: { not: null }, amountCents: { gt: paidAfterCents } },
        orderBy: { amountCents: 'asc' },
      });
      const result: PaymentReviewBackfillResult = {
        dryRun: options.dryRun,
        orders: orders.map((o) => ({
          number: o.number,
          status: o.status,
          totalCents: o.totalCents,
          paymentsCents: o.payments.reduce((sum, p) => sum + p.amountCents, 0),
        })),
        paidBeforeCents,
        paidAfterCents,
        milestonesReset: milestones.map((m) => ({ amountCents: m.amountCents })),
      };
      if (options.dryRun) return result;

      for (const order of orders) {
        const pending = await tx.paymentApproval.findFirst({ where: { orderId: order.id, status: 'PENDING' } });
        await tx.order.update({ where: { id: order.id }, data: { status: 'PAYMENT_REVIEW', paidAt: null } });
        if (!pending) {
          await tx.paymentApproval.create({
            data: {
              orderId: order.id,
              requestedById: order.payments[0]?.registeredById ?? order.sellerId ?? order.createdById,
              amountCents: order.payments.reduce((sum, p) => sum + p.amountCents, 0),
            },
          });
        }
        await audit.record(
          {
            action: 'order.sent_to_payment_review',
            outcome: 'SUCCESS',
            actor: ACTOR,
            entityType: 'order',
            entityId: order.id,
            eventId: event.id,
            metadata: { from: order.status, to: 'PAYMENT_REVIEW', source: 'payment-review-backfill' },
          },
          tx,
        );
      }
      if (milestones.length > 0) {
        await tx.goalMilestone.updateMany({
          where: { id: { in: milestones.map((m) => m.id) } },
          data: { reachedAt: null, reachedPaidCents: null },
        });
        for (const m of milestones) {
          await audit.record(
            {
              action: 'goal.milestone_updated',
              outcome: 'SUCCESS',
              actor: ACTOR,
              entityType: 'goal_milestone',
              entityId: m.id,
              eventId: event.id,
              metadata: { fields: ['reachedAt'], source: 'payment-review-backfill' },
            },
            tx,
          );
        }
      }
      return result;
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
}

const brl = (cents: number): string =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0 });

export function summarizePaymentReviewBackfill(r: PaymentReviewBackfillResult): string[] {
  return [
    r.dryRun ? 'SIMULAÇÃO (--dry-run): nada foi gravado.' : 'Aplicado.',
    `pedidos devolvidos para aprovação: ${r.orders.length}`,
    ...r.orders.map(
      (o) => `  - pedido #${o.number} (${o.status}) total ${brl(o.totalCents)} · pagamentos ${brl(o.paymentsCents)}`,
    ),
    `total da meta: ${brl(r.paidBeforeCents)} → ${brl(r.paidAfterCents)} (volta a subir a cada aprovação)`,
    `marcos que voltam a "não atingido": ${r.milestonesReset.length}${r.milestonesReset.length ? ` (${r.milestonesReset.map((m) => brl(m.amountCents)).join(', ')})` : ''}`,
  ];
}
