import { Prisma } from '../../../generated/prisma/client.js';
import type { CliContext } from '../../context.js';
import { paidTotal } from '../../../modules/events/paid-total.js';
import { log, TEST_LABEL_PREFIX, TEST_TICKET_PREFIX, testCustomerWhere, testUserWhere } from './marks.js';

type Tx = Prisma.TransactionClient;

export interface RemoveTestDataResult {
  dryRun: boolean;
  users: number;
  customers: number;
  tickets: number;
  orders: number;
  orderItems: number;
  payments: number;
  receiptFiles: number;
  otherFiles: number;
  discountRequests: number;
  paymentApprovals: number;
  cancellationRequests: number;
  whatsappContacts: number;
  notices: number;
  validations: number;
  incidents: number;
  /** Etiquetas de crachá impressas (ingresso de teste ou impressas por conta de teste). */
  labelPrints: number;
  /** Pedidos de impressão remota feitos por conta de teste (inclusive de ingressos reais; os de ingressos de teste caem em cascata). */
  printJobs: number;
  products: number;
  milestones: number;
  scheduleItems: number;
  categories: number;
  /** Marcos que voltam a "não atingido" (total pago real abaixo do valor). */
  milestonesReopened: number;
  /** Itens de teste mantidos porque algo REAL os referencia. */
  keptBecauseReal: string[];
  /** Check-ins feitos por conta de teste em ingressos reais (removidos; o status do ingresso é mantido). */
  validationsOnRealTickets: number;
}

/** Reverte a transação do --dry-run (nada é gravado). */
class DryRunRollback extends Error {}

const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id);

/** Notícias ligadas aos pedidos/marcos de teste, criadas por usuários de teste ou só para eles. */
async function findNoticeIds(tx: Tx, userIds: string[], orderIds: string[], milestoneIds: string[]): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM notices
     WHERE author_id = ANY(${userIds}::uuid[])
        OR (metadata->>'orderId') = ANY(${orderIds}::text[])
        OR (metadata->>'milestoneId') = ANY(${milestoneIds}::text[])
        OR (cardinality(target_user_ids) > 0 AND target_user_ids <@ ${userIds}::uuid[])`);
  return ids(rows);
}

/**
 * Remove TUDO que é de teste e tudo que foi feito com dados de teste (ver marks.ts). Só toca no que tem a marca
 * ou depende dela. `ticket_validations` e `checkin_incidents` (append-only) usam o mecanismo oficial da retenção
 * (`app.retention_purge`, só dentro da transação); `audit_logs` NÃO são tocados. Tudo em UMA transação; com
 * `dryRun` apenas conta (a transação é revertida).
 */
export async function removeTestData(
  ctx: CliContext,
  options: { dryRun: boolean; customersOnly?: boolean },
): Promise<RemoveTestDataResult> {
  const { prisma, audit } = ctx;
  const { dryRun } = options;
  const customersOnly = options.customersOnly === true;
    let result: RemoveTestDataResult | undefined;

  try {
    await prisma.$transaction(
      async (tx) => {
        // ── Identifica o que é de teste ──────────────────────────────────────────────────────────────
        const userIds = customersOnly ? [] : ids(await tx.user.findMany({ where: testUserWhere, select: { id: true } }));
        const customerIds = ids(await tx.customer.findMany({ where: testCustomerWhere, select: { id: true } }));
        const ticketIds = ids(
          await tx.ticket.findMany({
            where: { externalTicketId: { startsWith: TEST_TICKET_PREFIX }, customerId: { in: customerIds } },
            select: { id: true },
          }),
        );
        const labelled = { startsWith: TEST_LABEL_PREFIX };
        const productRows = customersOnly ? [] : await tx.product.findMany({ where: { name: labelled }, select: { id: true } });
        const milestoneIds = customersOnly ? [] : ids(await tx.goalMilestone.findMany({ where: { prize: labelled }, select: { id: true } }));
        const scheduleIds = customersOnly ? [] : ids(await tx.scheduleItem.findMany({ where: { title: labelled }, select: { id: true } }));
        const categoryRows = customersOnly ? [] : await tx.ticketCategory.findMany({ where: { name: labelled }, select: { id: true } });

        // ── Pedidos: do participante de teste OU vendidos/registrados por usuário de teste ──────────
        const orderIds = ids(
          await tx.order.findMany({
            where: {
              OR: [
                { customerId: { in: customerIds } },
                { sellerId: { in: userIds } },
                { createdById: { in: userIds } },
                { payments: { some: { registeredById: { in: userIds } } } },
              ],
            },
            select: { id: true },
          }),
        );
        const payments = await tx.payment.findMany({ where: { orderId: { in: orderIds } }, select: { id: true, receiptFileId: true } });
        const cancellations = await tx.cancellationRequest.findMany({
          where: { OR: [{ orderId: { in: orderIds } }, { requestedById: { in: userIds } }] },
          select: { id: true, refundReceiptFileId: true },
        });
        const discountIds = ids(
          await tx.discountRequest.findMany({
            where: { OR: [{ orderId: { in: orderIds } }, { requestedById: { in: userIds } }] },
            select: { id: true },
          }),
        );
        const paymentApprovalIds = ids(
          await tx.paymentApproval.findMany({
            where: { OR: [{ orderId: { in: orderIds } }, { requestedById: { in: userIds } }] },
            select: { id: true },
          }),
        );
        const contactIds = ids(
          await tx.whatsappContact.findMany({
            where: { OR: [{ orderId: { in: orderIds } }, { customerId: { in: customerIds } }, { userId: { in: userIds } }] },
            select: { id: true },
          }),
        );
        const noticeIds = await findNoticeIds(tx, userIds, orderIds, milestoneIds);

        // ── Arquivos: comprovantes dos pedidos, reembolsos, tudo enviado por usuário de teste e fotos ──
        const receiptIds = new Set<string>([
          ...payments.map((p) => p.receiptFileId),
          ...cancellations.map((c) => c.refundReceiptFileId).filter((v): v is string => v !== null),
        ]);
        const uploaded = ids(await tx.storedFile.findMany({ where: { uploadedById: { in: userIds } }, select: { id: true } }));
        const photos = (await tx.user.findMany({ where: { id: { in: userIds }, photoFileId: { not: null } }, select: { photoFileId: true } })).map(
          (u) => u.photoFileId as string,
        );
        const fileIds = [...new Set([...receiptIds, ...uploaded, ...photos])];

        // ── Check-ins e ocorrências (append-only) ─────────────────────────────────────────────────────
        const validationWhere: Prisma.TicketValidationWhereInput = { OR: [{ ticketId: { in: ticketIds } }, { validatedById: { in: userIds } }] };
        const incidentWhere: Prisma.CheckinIncidentWhereInput = {
          OR: [{ ticketId: { in: ticketIds } }, { customerId: { in: customerIds } }, { reportedById: { in: userIds } }],
        };
        const validationsOnRealTickets = await tx.ticketValidation.count({
          where: { validatedById: { in: userIds }, ticketId: { notIn: ticketIds } },
        });

        // ── Conflitos: algo REAL preso ao que seria apagado (aborta o remove inteiro) ───────────────────
        const conflicts: string[] = [];
        const realPaymentsOnFiles = await tx.payment.count({ where: { receiptFileId: { in: fileIds }, id: { notIn: payments.map((p) => p.id) } } });
        if (realPaymentsOnFiles > 0) conflicts.push(`${realPaymentsOnFiles} pagamento(s) reais usam comprovantes enviados por conta de teste`);
        const realImports = await tx.import.count({ where: { uploadedById: { in: userIds } } });
        if (realImports > 0) conflicts.push(`${realImports} importação(ões) foram feitas por contas de teste`);
        if (conflicts.length > 0 && !dryRun) throw new Error(`remoção abortada, nada foi apagado: ${conflicts.join('; ')}.`);

        // ── Contagens que dependem de cascata ────────────────────────────────────────────────────────
        const orderItems = await tx.orderItem.count({ where: { orderId: { in: orderIds } } });
        const validations = await tx.ticketValidation.count({ where: validationWhere });
        const incidents = await tx.checkinIncident.count({ where: incidentWhere });
        const labelPrintWhere: Prisma.BadgeLabelPrintWhereInput = { OR: [{ ticketId: { in: ticketIds } }, { printedById: { in: userIds } }] };
        const labelPrints = await tx.badgeLabelPrint.count({ where: labelPrintWhere });
        const printJobWhere: Prisma.BadgeLabelPrintJobWhereInput = { OR: [{ ticketId: { in: ticketIds } }, { requestedById: { in: userIds } }] };
        const printJobs = await tx.badgeLabelPrintJob.count({ where: printJobWhere });

        // ── Produtos / categorias: só se nada REAL os referenciar ─────────────────────────────────────
        const keptBecauseReal: string[] = [...conflicts.map((c) => `CONFLITO: ${c}`)];
        const productsFree = ids(
          await tx.product.findMany({
            where: { id: { in: ids(productRows) }, orderItems: { none: { orderId: { notIn: orderIds } } } },
            select: { id: true },
          }),
        );
        if (productsFree.length < productRows.length) keptBecauseReal.push(`${productRows.length - productsFree.length} produto(s) [TESTE] usado(s) em pedidos reais`);
        const categoriesFree = ids(
          await tx.ticketCategory.findMany({
            where: { id: { in: ids(categoryRows) }, tickets: { none: { id: { notIn: ticketIds } } } },
            select: { id: true },
          }),
        );
        if (categoriesFree.length < categoryRows.length) keptBecauseReal.push(`${categoryRows.length - categoriesFree.length} categoria(s) [TESTE] com ingressos reais`);

        // ── Meta: marcos atingidos que, sem os pedidos de teste, deixam de ser atingidos ───────────────
        const events = await tx.event.findMany({
          where: { milestones: { some: { reachedAt: { not: null } } } },
          select: { id: true, timezone: true, goalWindowStart: true, goalWindowEnd: true },
        });
        const reopen: string[] = [];
        for (const event of events) {
          const paid = await paidTotal(tx, event, orderIds);
          const reached = await tx.goalMilestone.findMany({
            where: { eventId: event.id, reachedAt: { not: null }, id: { notIn: milestoneIds }, amountCents: { gt: paid } },
            select: { id: true },
          });
          reopen.push(...ids(reached));
        }
        const reopenNotices = reopen.length > 0 ? await findNoticeIds(tx, [], [], reopen) : [];
        const allNotices = [...new Set([...noticeIds, ...reopenNotices])];

        result = {
          dryRun,
          users: userIds.length,
          customers: customerIds.length,
          tickets: ticketIds.length,
          orders: orderIds.length,
          orderItems,
          payments: payments.length,
          receiptFiles: receiptIds.size,
          otherFiles: fileIds.length - receiptIds.size,
          discountRequests: discountIds.length,
          paymentApprovals: paymentApprovalIds.length,
          cancellationRequests: cancellations.length,
          whatsappContacts: contactIds.length,
          notices: allNotices.length,
          validations,
          incidents,
          labelPrints,
          printJobs,
          products: productsFree.length,
          milestones: milestoneIds.length,
          scheduleItems: scheduleIds.length,
          categories: categoriesFree.length,
          milestonesReopened: reopen.length,
          keptBecauseReal,
          validationsOnRealTickets,
        };
        if (dryRun) throw new DryRunRollback();

        // ── Remoção (ordem das chaves estrangeiras) ───────────────────────────────────────────────────
        await tx.notice.deleteMany({ where: { id: { in: allNotices } } });
        await tx.whatsappContact.deleteMany({ where: { id: { in: contactIds } } });
        await tx.badgeLabelPrint.deleteMany({ where: labelPrintWhere });
        await tx.badgeLabelPrintJob.deleteMany({ where: printJobWhere });
        // Mecanismo oficial da retenção: vale só nesta transação (set_config local) e só para estas duas tabelas.
        await tx.$executeRaw`SELECT set_config('app.retention_purge', 'on', true)`;
        await tx.ticketValidation.deleteMany({ where: validationWhere });
        await tx.checkinIncident.deleteMany({ where: incidentWhere });
        await tx.$executeRaw`SELECT set_config('app.retention_purge', 'off', true)`;
        await tx.cancellationRequest.deleteMany({ where: { id: { in: ids(cancellations) } } });
        await tx.discountRequest.deleteMany({ where: { id: { in: discountIds } } });
        await tx.paymentApproval.deleteMany({ where: { id: { in: paymentApprovalIds } } });
        await tx.payment.deleteMany({ where: { id: { in: ids(payments) } } });
        await tx.order.deleteMany({ where: { id: { in: orderIds } } }); // itens e formulários em cascata
        await tx.storedFile.deleteMany({ where: { id: { in: fileIds } } });
        await tx.ticket.deleteMany({ where: { id: { in: ticketIds } } });
        await tx.customer.deleteMany({ where: { id: { in: customerIds }, tickets: { none: {} }, orders: { none: {} } } });
        await tx.user.deleteMany({ where: { id: { in: userIds } } }); // sessões, convites, acessos, leituras, push em cascata
        await tx.product.deleteMany({ where: { id: { in: productsFree } } });
        await tx.goalMilestone.deleteMany({ where: { id: { in: milestoneIds } } });
        await tx.scheduleItem.deleteMany({ where: { id: { in: scheduleIds } } });
        await tx.ticketCategory.deleteMany({ where: { id: { in: categoriesFree } } });
        await tx.goalMilestone.updateMany({ where: { id: { in: reopen } }, data: { reachedAt: null, reachedPaidCents: null } });

        if (userIds.length + customerIds.length + orderIds.length > 0) {
          await audit.record(
            {
              action: 'user.batch_imported',
              outcome: 'SUCCESS',
              actor: { label: 'CLI test-data' },
              entityType: 'user',
              metadata: { source: 'test-data', operation: 'remove', users: userIds.length, customers: customerIds.length, orders: orderIds.length },
            },
            tx,
          );
        }
      },
      { timeout: 300_000, maxWait: 30_000 },
    );
  } catch (error) {
    if (!(error instanceof DryRunRollback)) throw error;
  }

  const r = result as RemoveTestDataResult;
  const verb = dryRun ? 'removeria (dry-run, nada foi alterado)' : 'removido';
  log(`${verb}: ${r.users} usuário(s), ${r.customers} participante(s), ${r.tickets} ingresso(s).`);
  log(`  pedidos ${r.orders} (itens ${r.orderItems}, pagamentos ${r.payments}), comprovantes ${r.receiptFiles}, outros arquivos ${r.otherFiles}.`);
  log(`  aprovações: ${r.discountRequests} desconto(s), ${r.cancellationRequests} cancelamento(s), ${r.paymentApprovals} de pagamento; contatos WhatsApp ${r.whatsappContacts}; avisos ${r.notices}.`);
  log(`  check-ins/tentativas ${r.validations}, ocorrências ${r.incidents}, etiquetas impressas ${r.labelPrints}, pedidos de impressão ${r.printJobs}.`);
  log(`  produtos ${r.products}, marcos ${r.milestones}, cronograma ${r.scheduleItems}, categorias ${r.categories}; marcos reabertos ${r.milestonesReopened}.`);
  if (r.validationsOnRealTickets > 0) {
    log(`  AVISO: ${r.validationsOnRealTickets} check-in(s) de conta de teste em ingressos reais foram removidos (o status do ingresso é mantido).`);
  }
  for (const note of r.keptBecauseReal) log(`  MANTIDO/ATENÇÃO: ${note}`);
  return r;
}
