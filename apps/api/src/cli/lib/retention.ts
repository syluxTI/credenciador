import type { CliContext } from '../context.js';

const DAY_MS = 86_400_000;

export interface RetentionResult {
  sessions: number;
  staffInvites: number;
  rateLimits: number;
  importRows: number;
  auditLogs: number;
  /** Só com RETENTION_AFTER_EVENT_DAYS. */
  validationsAfterEvent: number;
  ticketsAfterEvent: number;
  customersAfterEvent: number;
}

/**
 * Rotina de retenção (docs/05 §9). Agendável (cron do Railway etc.): `npm run retention -w @credenciador/api`.
 *
 *  - sessões, tokens de redefinição, convites vencidos, usados ou revogados e contadores de limite: RETENTION_EXPIRED_DAYS após expirar;
 *  - linhas de preparo de importações concluídas: RETENTION_IMPORT_ROWS_DAYS;
 *  - auditoria: RETENTION_AUDIT_DAYS (mínimo legal de 6 meses: o schema de ambiente impede < 30 dias);
 *  - cadastro/ingressos/validações de eventos encerrados: SOMENTE se RETENTION_AFTER_EVENT_DAYS estiver definido.
 *
 * As tabelas append-only só aceitam DELETE dentro de transação com `SET LOCAL app.retention_purge = 'on'`.
 */
export async function runRetention(ctx: CliContext, now: Date = new Date()): Promise<RetentionResult> {
  const { prisma, env } = ctx;
  const before = (days: number): Date => new Date(now.getTime() - days * DAY_MS);
  const expiredCutoff = before(env.RETENTION_EXPIRED_DAYS);

  const sessions = await prisma.session.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: expiredCutoff } },
        { idleExpiresAt: { lt: expiredCutoff } },
        { revokedAt: { lt: expiredCutoff } },
      ],
    },
  });
  const staffInvites = await prisma.staffInvite.deleteMany({
    where: { OR: [{ expiresAt: { lt: expiredCutoff } }, { usedAt: { lt: expiredCutoff } }, { revokedAt: { lt: expiredCutoff } }] },
  });
  const rateLimits = await prisma.rateLimit.deleteMany({
    where: { updatedAt: { lt: expiredCutoff }, OR: [{ blockedUntil: null }, { blockedUntil: { lt: now } }] },
  });
  const importRows = await prisma.importRow.deleteMany({
    where: {
      import: {
        status: { in: ['COMPLETED', 'FAILED', 'CANCELED'] },
        OR: [
          { finishedAt: { lt: before(env.RETENTION_IMPORT_ROWS_DAYS) } },
          { finishedAt: null, updatedAt: { lt: before(env.RETENTION_IMPORT_ROWS_DAYS) } },
        ],
      },
    },
  });

  const auditLogs = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.retention_purge', 'on', true)`;
    return tx.auditLog.deleteMany({ where: { occurredAt: { lt: before(env.RETENTION_AUDIT_DAYS) } } });
  });

  let validationsAfterEvent = 0;
  let ticketsAfterEvent = 0;
  let customersAfterEvent = 0;
  if (env.RETENTION_AFTER_EVENT_DAYS !== undefined) {
    const cutoff = before(env.RETENTION_AFTER_EVENT_DAYS);
    const events = await prisma.event.findMany({ where: { endsAt: { lt: cutoff } }, select: { id: true } });
    const eventIds = events.map((event) => event.id);
    if (eventIds.length > 0) {
      await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.retention_purge', 'on', true)`;
          const holders = await tx.ticket.findMany({
            where: { eventId: { in: eventIds } },
            select: { customerId: true },
            distinct: ['customerId'],
          });
          validationsAfterEvent = (
            await tx.ticketValidation.deleteMany({ where: { ticket: { eventId: { in: eventIds } } } })
          ).count;
          ticketsAfterEvent = (await tx.ticket.deleteMany({ where: { eventId: { in: eventIds } } })).count;
          // Titulares desses eventos que ficaram sem ingresso nem pedido: remove o cadastro.
          const orphans = await tx.customer.findMany({
            where: { id: { in: holders.map((holder) => holder.customerId) }, tickets: { none: {} }, orders: { none: {} } },
            select: { id: true },
          });
          const orphanIds = orphans.map((customer) => customer.id);
          customersAfterEvent = (await tx.customer.deleteMany({ where: { id: { in: orphanIds } } })).count;
        },
        { timeout: 120_000 },
      );
    }
  }

  return {
    sessions: sessions.count,
    staffInvites: staffInvites.count,
    rateLimits: rateLimits.count,
    importRows: importRows.count,
    auditLogs: auditLogs.count,
    validationsAfterEvent,
    ticketsAfterEvent,
    customersAfterEvent,
  };
}
