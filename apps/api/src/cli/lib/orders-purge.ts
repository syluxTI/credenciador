import { Prisma } from '../../generated/prisma/client.js';
import type { CliContext } from '../context.js';

export interface OrdersPurgeResult {
  dryRun: boolean;
  orders: { number: number; status: string; totalCents: number }[];
  payments: number;
  receiptFiles: number;
  discountRequests: number;
  cancellationRequests: number;
  paymentApprovals: number;
  whatsappContacts: number;
  notices: number;
  milestonesReset: number;
}

const ACTOR = { label: 'CLI orders-purge' } as const;

/**
 * Remove TODAS as vendas (pedidos de qualquer status) do evento padrão, com o que pende delas: itens, formulário e sócio
 * (cascata), aprovações de pagamento, pagamentos e comprovantes, descontos, cancelamentos e comprovantes de estorno,
 * contatos de WhatsApp do pedido e avisos que apontam para os pedidos. O histórico de contato do participante fica
 * (sem o vínculo com o pedido). Marcos da meta atingidos voltam a "não atingido" e os avisos de marco saem.
 * Mantém participantes, ingressos, check-ins, equipe, cardápio e auditoria. Tudo numa transação e auditado.
 */
export async function purgeOrders(ctx: Pick<CliContext, 'prisma' | 'audit'>, options: { dryRun: boolean }): Promise<OrdersPurgeResult> {
  const { prisma, audit } = ctx;
  return prisma.$transaction(
    async (tx) => {
      const event = await tx.event.findFirstOrThrow({ where: { isDefault: true } });
      const orders = await tx.order.findMany({
        where: { eventId: event.id },
        select: { id: true, number: true, status: true, totalCents: true },
        orderBy: { number: 'asc' },
      });
      const orderIds = orders.map((o) => o.id);
      const payments = await tx.payment.findMany({ where: { orderId: { in: orderIds } }, select: { id: true, receiptFileId: true } });
      const cancellations = await tx.cancellationRequest.findMany({
        where: { orderId: { in: orderIds } },
        select: { id: true, refundReceiptFileId: true },
      });
      const fileIds = [
        ...payments.map((p) => p.receiptFileId),
        ...cancellations.map((c) => c.refundReceiptFileId).filter((v): v is string => v !== null),
      ];
      const milestones = await tx.goalMilestone.findMany({ where: { eventId: event.id, reachedAt: { not: null } }, select: { id: true } });
      const milestoneIds = milestones.map((m) => m.id);
      const notices = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT n.id::text AS id FROM notices n
         WHERE n.metadata->>'orderId' = ANY(${orderIds}::text[])
            OR (n.kind = 'MILESTONE' AND n.metadata->>'milestoneId' = ANY(${milestoneIds}::text[]))`);
      const result: OrdersPurgeResult = {
        dryRun: options.dryRun,
        orders: orders.map((o) => ({ number: o.number, status: o.status, totalCents: o.totalCents })),
        payments: payments.length,
        receiptFiles: fileIds.length,
        discountRequests: await tx.discountRequest.count({ where: { orderId: { in: orderIds } } }),
        cancellationRequests: cancellations.length,
        paymentApprovals: await tx.paymentApproval.count({ where: { orderId: { in: orderIds } } }),
        whatsappContacts: await tx.whatsappContact.count({ where: { orderId: { in: orderIds } } }),
        notices: notices.length,
        milestonesReset: milestones.length,
      };
      if (options.dryRun || orders.length === 0) return result;

      await tx.notice.deleteMany({ where: { id: { in: notices.map((n) => n.id) } } });
      await tx.whatsappContact.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.cancellationRequest.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.discountRequest.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.payment.updateMany({ where: { orderId: { in: orderIds } }, data: { rejectedInApprovalId: null } });
      await tx.paymentApproval.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.payment.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.order.deleteMany({ where: { id: { in: orderIds } } }); // itens, formulário e sócio em cascata
      await tx.storedFile.deleteMany({ where: { id: { in: fileIds } } });
      if (milestoneIds.length > 0) {
        await tx.goalMilestone.updateMany({ where: { id: { in: milestoneIds } }, data: { reachedAt: null, reachedPaidCents: null } });
      }
      for (const order of orders) {
        await audit.record(
          {
            action: 'order.deleted',
            outcome: 'SUCCESS',
            actor: ACTOR,
            entityType: 'order',
            entityId: order.id,
            eventId: event.id,
            metadata: { number: order.number, status: order.status, source: 'orders-purge' },
          },
          tx,
        );
      }
      return result;
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
}

const brl = (cents: number): string =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0 });

export function summarizeOrdersPurge(r: OrdersPurgeResult): string[] {
  return [
    r.dryRun ? 'SIMULAÇÃO (--dry-run): nada foi apagado.' : 'Aplicado.',
    `pedidos: ${r.orders.length}`,
    ...r.orders.map((o) => `  - pedido #${o.number} (${o.status}) total ${brl(o.totalCents)}`),
    `pagamentos: ${r.payments} · comprovantes: ${r.receiptFiles} · descontos: ${r.discountRequests} · cancelamentos: ${r.cancellationRequests} · aprovações de pagamento: ${r.paymentApprovals}`,
    `contatos de WhatsApp: ${r.whatsappContacts} · avisos: ${r.notices} · marcos que voltam a "não atingido": ${r.milestonesReset}`,
  ];
}
