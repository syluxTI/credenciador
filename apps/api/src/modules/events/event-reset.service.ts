import { Injectable } from '@nestjs/common';
import type { EventResetBaseline, EventResetCounts, EventResetPreview, EventResetResult } from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import { type Event, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from './events.service.js';
import { paidTotal } from './paid-total.js';

type Tx = Prisma.TransactionClient;

const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id);

/** Deslocamento (ms) do fuso em relação ao UTC no instante dado. */
function zoneOffsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instante (UTC) em que começa o dia "AAAA-MM-DD" no fuso informado. */
export function startOfDayInZone(day: string, timeZone: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - zoneOffsetMs(timeZone, new Date(guess));
  return new Date(guess - zoneOffsetMs(timeZone, new Date(first)));
}

/** Data "AAAA-MM-DD" do instante no fuso informado. */
function dayInZone(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/** Valor de contato (e-mail/WhatsApp) a devolver a um participante antigo. */
interface ContactRevert {
  id: string;
  value: string | null;
}

interface Plan {
  orderIds: string[];
  orderItems: number;
  paymentIds: string[];
  fileIds: string[];
  receiptFiles: number;
  discountIds: string[];
  cancellationIds: string[];
  validationIds: string[];
  incidentIds: string[];
  labelPrintIds: string[];
  printJobIds: string[];
  contactIds: string[];
  noticeIds: string[];
  assistantIds: string[];
  contactChangeIds: string[];
  importIds: string[];
  newTicketIds: string[];
  newCustomerIds: string[];
  /** Ingressos antigos com check-ins apagados. */
  revertTicketIds: string[];
  /** Ingressos antigos revogados depois do ponto (e não restaurados depois dele). */
  unrevokeTicketIds: string[];
  /** E-mail/WhatsApp de participantes antigos devolvidos pelo histórico. */
  emailReverts: ContactRevert[];
  phoneReverts: ContactRevert[];
  reopenMilestoneIds: string[];
  oldOrdersKept: number;
  oldTicketsKept: number;
  oldCustomersKept: number;
}

/**
 * Primeira mudança do campo depois do ponto, por participante antigo: o valor anterior dela é o do ponto de partida,
 * desde que nenhuma alteração SEM histórico (edição do cadastro, troca de WhatsApp na porta, formulário vindo de vazio)
 * tenha acontecido entre o ponto e ela. Nesses casos o valor do ponto é desconhecido e o contato fica como está.
 */
async function contactReverts(tx: Tx, baseline: Date, field: 'EMAIL' | 'PHONE'): Promise<ContactRevert[]> {
  const key = field === 'EMAIL' ? 'email' : 'phone';
  const untracked =
    field === 'PHONE'
      ? Prisma.sql`(a.action = 'customer.phone_changed'
                    OR (a.action IN ('customer.updated', 'customer.updated_from_form') AND a.metadata->'fields' @> ${JSON.stringify([key])}::jsonb))`
      : Prisma.sql`(a.action IN ('customer.updated', 'customer.updated_from_form') AND a.metadata->'fields' @> ${JSON.stringify([key])}::jsonb)`;
  return tx.$queryRaw<ContactRevert[]>(Prisma.sql`
    WITH first_change AS (
      SELECT DISTINCT ON (h.customer_id) h.customer_id, h.previous_value, h.created_at
        FROM customer_contact_changes h
        JOIN customers c ON c.id = h.customer_id AND c.created_at <= ${baseline}
       WHERE h.field = ${field}::"ContactField" AND h.created_at > ${baseline}
       ORDER BY h.customer_id, h.created_at ASC, h.id ASC
    )
    SELECT f.customer_id::text AS id, f.previous_value AS value
      FROM first_change f
     WHERE NOT EXISTS (
       SELECT 1 FROM audit_logs a
        WHERE a.entity_type = 'customer' AND a.entity_id = f.customer_id::text
          AND a.occurred_at > ${baseline} AND a.occurred_at < f.created_at
          AND ${untracked})`);
}

@Injectable()
export class EventResetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  /** Início do primeiro dia do evento (fuso do evento); sem dias, o dia de starts_at; nulo sem nenhum dos dois. */
  private allowedUntil(event: Pick<Event, 'days' | 'timezone' | 'startsAt'>): Date | null {
    const first = [...event.days].sort((a, b) => a.getTime() - b.getTime())[0];
    if (first) return startOfDayInZone(first.toISOString().slice(0, 10), event.timezone);
    return event.startsAt ? startOfDayInZone(dayInZone(event.startsAt, event.timezone), event.timezone) : null;
  }

  private started(event: Event, now: Date): boolean {
    const until = this.allowedUntil(event);
    return until !== null && now.getTime() >= until.getTime();
  }

  private blockedReason(event: Event, now: Date): string | null {
    if (this.started(event, now)) {
      return 'O reset só é permitido antes do início do evento. O evento já começou, então os dados não podem mais ser apagados.';
    }
    if (!event.resetBaselineAt) return 'O ponto de partida ainda não foi definido para este evento.';
    return null;
  }

  private counts(plan: Plan): EventResetCounts {
    return {
      orders: plan.orderIds.length,
      orderItems: plan.orderItems,
      payments: plan.paymentIds.length,
      receiptFiles: plan.receiptFiles,
      discountRequests: plan.discountIds.length,
      cancellationRequests: plan.cancellationIds.length,
      validations: plan.validationIds.length,
      incidents: plan.incidentIds.length,
      labelPrints: plan.labelPrintIds.length,
      printJobs: plan.printJobIds.length,
      whatsappContacts: plan.contactIds.length,
      notices: plan.noticeIds.length,
      assistantMessages: plan.assistantIds.length,
      contactChanges: plan.contactChangeIds.length,
      customers: plan.newCustomerIds.length,
      tickets: plan.newTicketIds.length,
      imports: plan.importIds.length,
      ticketsReverted: plan.revertTicketIds.length,
      ticketsUnrevoked: plan.unrevokeTicketIds.length,
      customersContactReverted: new Set([...plan.emailReverts, ...plan.phoneReverts].map((r) => r.id)).size,
      milestonesReopened: plan.reopenMilestoneIds.length,
      oldOrdersKept: plan.oldOrdersKept,
      oldTicketsKept: plan.oldTicketsKept,
      oldCustomersKept: plan.oldCustomersKept,
    };
  }

  /** Levanta tudo que seria apagado/revertido (só leitura). */
  private async plan(tx: Tx, event: Event, baseline: Date): Promise<Plan> {
    const after = { gt: baseline };
    const eventId = event.id;
    const orderIds = ids(await tx.order.findMany({ where: { eventId, createdAt: after }, select: { id: true } }));
    // Só o que pende dos pedidos NOVOS. Pedido anterior ao ponto fica inteiro, inclusive com o que foi lançado nele depois:
    // apagar o pagamento e manter o pedido "pago" (ou o cancelamento e manter "cancelado") deixaria meta e caixa incoerentes.
    const payments = await tx.payment.findMany({ where: { orderId: { in: orderIds } }, select: { id: true, receiptFileId: true } });
    const cancellations = await tx.cancellationRequest.findMany({
      where: { orderId: { in: orderIds } },
      select: { id: true, refundReceiptFileId: true },
    });
    // Comprovantes enviados depois do ponto que não ficaram presos a nada (envio sem o registro do pagamento).
    const orphanFiles = await tx.storedFile.findMany({
      where: {
        createdAt: after,
        purpose: { in: ['PAYMENT_RECEIPT', 'REFUND_RECEIPT'] },
        payment: { is: null },
        cancellationRefund: { is: null },
        userPhoto: { is: null },
      },
      select: { id: true },
    });
    const receiptIds = new Set<string>([
      ...payments.map((p) => p.receiptFileId),
      ...cancellations.map((c) => c.refundReceiptFileId).filter((v): v is string => v !== null),
      ...ids(orphanFiles),
    ]);
    const validationIds = ids(await tx.ticketValidation.findMany({ where: { eventId, createdAt: after }, select: { id: true } }));
    const newTicketIds = ids(await tx.ticket.findMany({ where: { eventId, createdAt: after }, select: { id: true } }));
    const newCustomerIds = ids(
      await tx.customer.findMany({
        where: {
          createdAt: after,
          // só some quem não tem nada anterior ao ponto de partida preso a si
          tickets: { none: { createdAt: { lte: baseline } } },
          orders: { none: { createdAt: { lte: baseline } } },
          incidents: { none: { createdAt: { lte: baseline } } },
        },
        select: { id: true },
      }),
    );
    const revertRows = await tx.ticketValidation.findMany({
      where: { eventId, createdAt: after, ticket: { createdAt: { lte: baseline } } },
      select: { ticketId: true },
      distinct: ['ticketId'],
    });
    // Ingressos antigos restaurados, transferidos ou alterados por importação depois do ponto: sem histórico do estado
    // anterior, ficam como estão (contados para conferência).
    const touched = await tx.$queryRaw<{ id: string; action: string }[]>(Prisma.sql`
      SELECT DISTINCT a.entity_id AS id, a.action
        FROM audit_logs a
        JOIN tickets t ON t.id::text = a.entity_id
       WHERE a.action IN ('ticket.restored', 'ticket.transferred') AND a.occurred_at > ${baseline}
         AND t.event_id = ${eventId}::uuid AND t.created_at <= ${baseline}
      UNION
      SELECT DISTINCT r.ticket_id::text AS id, 'import' AS action
        FROM import_rows r
        JOIN imports i ON i.id = r.import_id
        JOIN tickets t ON t.id = r.ticket_id
       WHERE i.event_id = ${eventId}::uuid AND i.created_at > ${baseline} AND r.result = 'UPDATED'
         AND t.created_at <= ${baseline}`);
    // Participantes antigos com cadastro alterado depois do ponto (edição, formulário, troca de WhatsApp, importação).
    const keptCustomers = await tx.$queryRaw<{ n: number }[]>(Prisma.sql`
      SELECT COUNT(DISTINCT c.id)::int AS n
        FROM (SELECT a.entity_id AS id FROM audit_logs a
               WHERE a.action IN ('customer.updated', 'customer.updated_from_form', 'customer.phone_changed')
                 AND a.occurred_at > ${baseline}
              UNION
              SELECT r.customer_id::text FROM import_rows r JOIN imports i ON i.id = r.import_id
               WHERE i.event_id = ${eventId}::uuid AND i.created_at > ${baseline}
                 AND r.result IN ('CREATED', 'UPDATED') AND r.customer_id IS NOT NULL) x
        JOIN customers c ON c.id::text = x.id AND c.created_at <= ${baseline}`);
    const restoredIds = touched.filter((r) => r.action === 'ticket.restored').map((r) => r.id);
    // Revogado depois do ponto e nunca restaurado depois dele: estava PENDING no ponto (só PENDING é revogável).
    const unrevoke = await tx.ticket.findMany({
      where: { eventId, createdAt: { lte: baseline }, status: 'REVOKED', revokedAt: after, id: { notIn: restoredIds } },
      select: { id: true },
    });
    const emailReverts = await contactReverts(tx, baseline, 'EMAIL');
    const phoneReverts = await contactReverts(tx, baseline, 'PHONE');
    // Histórico apagado: o dos campos devolvidos e o dos participantes novos. O de quem fica como está continua
    // (explica o valor atual para quem for conferir).
    const contactChangeIds = ids(
      await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT h.id::text AS id FROM customer_contact_changes h
         WHERE h.created_at > ${baseline}
           AND ((h.field = 'EMAIL' AND h.customer_id = ANY(${emailReverts.map((r) => r.id)}::uuid[]))
             OR (h.field = 'PHONE' AND h.customer_id = ANY(${phoneReverts.map((r) => r.id)}::uuid[]))
             OR h.customer_id = ANY(${newCustomerIds}::uuid[]))`),
    );
    const notices = await tx.notice.findMany({
      where: { createdAt: after, OR: [{ eventId }, { eventId: null }] },
      select: { id: true },
    });

    // Marcos atingidos DEPOIS do ponto que, sem os pedidos apagados, ficam acima do total pago real. Marco atingido antes
    // do ponto não é desfeito (regra da meta: reached_at não volta atrás por cancelamento).
    const paid = await paidTotal(tx, event, orderIds);
    const reopen = await tx.goalMilestone.findMany({
      where: { eventId, reachedAt: after, amountCents: { gt: paid } },
      select: { id: true },
    });

    return {
      orderIds,
      orderItems: await tx.orderItem.count({ where: { orderId: { in: orderIds } } }),
      paymentIds: ids(payments),
      fileIds: [...receiptIds],
      receiptFiles: receiptIds.size,
      discountIds: ids(await tx.discountRequest.findMany({ where: { orderId: { in: orderIds } }, select: { id: true } })),
      cancellationIds: ids(cancellations),
      validationIds,
      incidentIds: ids(await tx.checkinIncident.findMany({ where: { eventId, createdAt: after }, select: { id: true } })),
      labelPrintIds: ids(await tx.badgeLabelPrint.findMany({ where: { eventId, printedAt: after }, select: { id: true } })),
      printJobIds: ids(await tx.badgeLabelPrintJob.findMany({ where: { eventId, createdAt: after }, select: { id: true } })),
      contactIds: ids(await tx.whatsappContact.findMany({ where: { createdAt: after }, select: { id: true } })),
      noticeIds: ids(notices),
      assistantIds: ids(await tx.assistantMessage.findMany({ where: { createdAt: after }, select: { id: true } })),
      contactChangeIds,
      importIds: ids(await tx.import.findMany({ where: { eventId, createdAt: after }, select: { id: true } })),
      newTicketIds,
      newCustomerIds,
      revertTicketIds: revertRows.map((r) => r.ticketId),
      unrevokeTicketIds: ids(unrevoke),
      emailReverts,
      phoneReverts,
      reopenMilestoneIds: ids(reopen),
      oldOrdersKept: await tx.order.count({ where: { eventId, createdAt: { lte: baseline }, updatedAt: after } }),
      oldTicketsKept: new Set(touched.map((r) => r.id)).size,
      oldCustomersKept: keptCustomers[0]?.n ?? 0,
    };
  }

  async preview(): Promise<EventResetPreview> {
    const event = await this.events.resolve();
    const now = new Date();
    const until = this.allowedUntil(event);
    const reason = this.blockedReason(event, now);
    const baseline = event.resetBaselineAt;
    const counts = baseline
      ? this.counts(await this.prisma.$transaction((tx) => this.plan(tx, event, baseline), { timeout: 60_000 }))
      : this.counts(this.emptyPlan());
    return {
      baselineAt: baseline?.toISOString() ?? null,
      allowedUntil: until?.toISOString() ?? null,
      allowed: reason === null,
      reason,
      canMarkBaseline: !this.started(event, now),
      preview: counts,
    };
  }

  private emptyPlan(): Plan {
    return {
      orderIds: [], orderItems: 0, paymentIds: [], fileIds: [], receiptFiles: 0, discountIds: [], cancellationIds: [],
      validationIds: [], incidentIds: [], labelPrintIds: [], printJobIds: [], contactIds: [], noticeIds: [],
      assistantIds: [], contactChangeIds: [], importIds: [], newTicketIds: [], newCustomerIds: [], revertTicketIds: [],
      unrevokeTicketIds: [], emailReverts: [], phoneReverts: [], reopenMilestoneIds: [],
      oldOrdersKept: 0, oldTicketsKept: 0, oldCustomersKept: 0,
    };
  }

  async reset(actor: AuthUser, request: Request): Promise<EventResetResult> {
    const current = await this.events.resolve();
    const early = this.blockedReason(current, new Date());
    if (early) throw new AppException('EVENT_RESET_NOT_ALLOWED', 409, early);

    const { event, baseline, counts } = await this.prisma.$transaction(
      async (tx) => {
        // Trava o evento: dois resets (ou um reset e a mudança do ponto de partida) não correm juntos. Relê o evento
        // depois da trava: o ponto de partida usado é o que vale agora, não o lido antes de esperar a trava.
        await tx.$queryRaw`SELECT id FROM events WHERE id = ${current.id}::uuid FOR UPDATE`;
        const event = await tx.event.findUniqueOrThrow({ where: { id: current.id } });
        const reason = this.blockedReason(event, new Date());
        if (reason) throw new AppException('EVENT_RESET_NOT_ALLOWED', 409, reason);
        const baseline = event.resetBaselineAt as Date;
        // Mesma trava do GoalService.recalculate: nenhum marco é marcado com pedidos que estão sendo apagados.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`goal:${event.id}`}))`;
        const plan = await this.plan(tx, event, baseline);

        // Antes de apagar o histórico: e-mail/WhatsApp de participantes antigos voltam ao valor do ponto de partida.
        // customers.email/phone não são únicos (só o documento é), então devolver o valor anterior não colide.
        if (plan.emailReverts.length > 0) {
          await tx.$executeRaw(Prisma.sql`
            UPDATE customers c SET email = v.value, updated_at = now()
              FROM (SELECT unnest(${plan.emailReverts.map((r) => r.id)}::uuid[]) AS id,
                           unnest(${plan.emailReverts.map((r) => r.value)}::text[]) AS value) v
             WHERE c.id = v.id`);
        }
        if (plan.phoneReverts.length > 0) {
          // "Alterado em/por" volta ao da última troca anterior ao ponto (histórico do formulário ou troca na porta).
          await tx.$executeRaw(Prisma.sql`
            UPDATE customers c SET phone = v.value, phone_changed_at = e.at, phone_changed_by_id = e.by, updated_at = now()
              FROM (SELECT unnest(${plan.phoneReverts.map((r) => r.id)}::uuid[]) AS id,
                           unnest(${plan.phoneReverts.map((r) => r.value)}::text[]) AS value) v
              LEFT JOIN LATERAL (
                SELECT x.at, x.by FROM (
                  SELECT h.created_at AS at, h.changed_by_id AS by FROM customer_contact_changes h
                   WHERE h.customer_id = v.id AND h.field = 'PHONE' AND h.created_at <= ${baseline}
                  UNION ALL
                  SELECT a.occurred_at, u.id FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
                   WHERE a.entity_type = 'customer' AND a.entity_id = v.id::text
                     AND a.action = 'customer.phone_changed' AND a.occurred_at <= ${baseline}
                ) x ORDER BY x.at DESC LIMIT 1
              ) e ON true
             WHERE c.id = v.id`);
        }

        await tx.notice.deleteMany({ where: { id: { in: plan.noticeIds } } });
        await tx.assistantMessage.deleteMany({ where: { id: { in: plan.assistantIds } } });
        await tx.whatsappContact.deleteMany({ where: { id: { in: plan.contactIds } } });
        await tx.customerContactChange.deleteMany({ where: { id: { in: plan.contactChangeIds } } });
        await tx.badgeLabelPrint.deleteMany({ where: { id: { in: plan.labelPrintIds } } });
        await tx.badgeLabelPrintJob.deleteMany({ where: { id: { in: plan.printJobIds } } });
        // Mecanismo oficial da retenção (como no CLI test-data): vale só nesta transação e só para estas duas tabelas.
        await tx.$executeRaw`SELECT set_config('app.retention_purge', 'on', true)`;
        await tx.ticketValidation.deleteMany({ where: { id: { in: plan.validationIds } } });
        await tx.checkinIncident.deleteMany({ where: { id: { in: plan.incidentIds } } });
        await tx.$executeRaw`SELECT set_config('app.retention_purge', 'off', true)`;
        await tx.cancellationRequest.deleteMany({ where: { id: { in: plan.cancellationIds } } });
        await tx.discountRequest.deleteMany({ where: { id: { in: plan.discountIds } } });
        await tx.paymentApproval.deleteMany({ where: { orderId: { in: plan.orderIds } } });
        await tx.payment.deleteMany({ where: { id: { in: plan.paymentIds } } });
        await tx.order.deleteMany({ where: { id: { in: plan.orderIds } } }); // itens, formulário e sócio em cascata
        await tx.storedFile.deleteMany({ where: { id: { in: plan.fileIds } } });
        await tx.import.deleteMany({ where: { id: { in: plan.importIds } } }); // linhas e erros em cascata
        await tx.ticket.deleteMany({ where: { id: { in: plan.newTicketIds } } });
        // Participante preso a algo que fica (ingresso/pedido/ocorrência/contato de outro evento) não é apagado.
        const deletedCustomers = await tx.customer.deleteMany({
          where: { id: { in: plan.newCustomerIds }, tickets: { none: {} }, orders: { none: {} }, incidents: { none: {} }, whatsappContacts: { none: {} } },
        });

        // O banco trava ingresso VALIDATED; a exceção vale só nesta transação (mesmo mecanismo da retenção).
        await tx.$executeRaw`SELECT set_config('app.event_reset', 'on', true)`;
        // Ingressos antigos: status e primeiro check-in recalculados a partir das validações que sobraram
        // (VALIDATED = existe check-in aprovado em qualquer dia; validated_at = o primeiro deles).
        await tx.$executeRaw(Prisma.sql`
          UPDATE tickets t SET
                 status = CASE WHEN t.status = 'REVOKED' THEN t.status
                               WHEN EXISTS (SELECT 1 FROM ticket_validations v WHERE v.ticket_id = t.id AND v.outcome = 'APPROVED')
                               THEN 'VALIDATED'::"TicketStatus" ELSE 'PENDING'::"TicketStatus" END,
                 validated_at = CASE WHEN t.status = 'REVOKED' THEN t.validated_at
                                     ELSE (SELECT MIN(v.created_at) FROM ticket_validations v WHERE v.ticket_id = t.id AND v.outcome = 'APPROVED') END,
                 updated_at = now()
           WHERE t.id = ANY(${plan.revertTicketIds}::uuid[])`);
        // Revogados depois do ponto: só ingresso PENDING é revogável, então voltam a PENDING.
        await tx.ticket.updateMany({
          where: { id: { in: plan.unrevokeTicketIds } },
          data: { status: 'PENDING', revokedAt: null, revokedReason: null, revokedById: null, revokedImportId: null },
        });
        await tx.$executeRaw`SELECT set_config('app.event_reset', 'off', true)`;
        await tx.goalMilestone.updateMany({
          where: { id: { in: plan.reopenMilestoneIds } },
          data: { reachedAt: null, reachedPaidCents: null },
        });

        const result = { ...this.counts(plan), customers: deletedCustomers.count };
        await this.audit.record(
          {
            action: 'event.reset',
            outcome: 'SUCCESS',
            actor: { userId: actor.id, roles: actor.roles, label: actor.name },
            entityType: 'event',
            entityId: event.id,
            eventId: event.id,
            metadata: { baselineAt: baseline.toISOString(), ...result },
            request,
          },
          tx,
        );
        return { event, baseline, counts: result };
      },
      { timeout: 300_000, maxWait: 30_000 },
    );

    const now = new Date();
    const paid = await this.prisma.$transaction((tx) => paidTotal(tx, event, []));
    this.realtime.publish('meta:atualizada', { paidCents: paid, updatedAt: now.toISOString() }, { all: true });
    this.realtime.publish('evento:resetado', { at: now.toISOString() }, { all: true });
    return { baselineAt: baseline.toISOString(), resetAt: now.toISOString(), counts };
  }

  /** Ponto de partida = agora (para quando já há dados reais cadastrados e a equipe ainda quer testar). Só avança. */
  async setBaseline(actor: AuthUser, request: Request): Promise<EventResetBaseline> {
    const current = await this.events.resolve();
    return this.prisma.$transaction(async (tx) => {
      // Mesma trava do reset: não muda o ponto no meio de um reset.
      await tx.$queryRaw`SELECT id FROM events WHERE id = ${current.id}::uuid FOR UPDATE`;
      const event = await tx.event.findUniqueOrThrow({ where: { id: current.id } });
      const now = new Date();
      if (this.started(event, now)) {
        throw new AppException('EVENT_RESET_NOT_ALLOWED', 409, 'O evento já começou: o ponto de partida não pode mais ser alterado.');
      }
      if (event.resetBaselineAt && now.getTime() <= event.resetBaselineAt.getTime()) {
        throw new AppException('EVENT_RESET_NOT_ALLOWED', 409, 'O novo ponto de partida não pode ser anterior ao atual.');
      }
      await tx.event.update({ where: { id: event.id }, data: { resetBaselineAt: now } });
      await this.audit.record(
        {
          action: 'event.reset_baseline_set',
          outcome: 'SUCCESS',
          actor: { userId: actor.id, roles: actor.roles, label: actor.name },
          entityType: 'event',
          entityId: event.id,
          eventId: event.id,
          metadata: { previousBaselineAt: event.resetBaselineAt?.toISOString() ?? null, baselineAt: now.toISOString() },
          request,
        },
        tx,
      );
      return { baselineAt: now.toISOString() };
    });
  }
}
