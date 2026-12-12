import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import {
  type ImportOptions,
  type ImportResultSummary,
  importOptionsSchema,
  importResultSummarySchema,
  normalizeKey,
  normalizeSearchText,
} from '@credenciador/shared';
import { TicketTokenService } from '../../core/ticket-token.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type TxClient } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { matchTicket, ticketLookupSelect, toExistingTicket } from './import-ticket-lookup.js';
import { decideEnrich, loadCustomerIndex } from './enrich.js';
import { decide, type StoredRowData } from './import-rules.js';

const BATCH_SIZE = 500;
const STALE_HEARTBEAT_MS = 2 * 60_000;
const RECOVERY_INTERVAL_MS = 60_000;

export const emptyResultSummary = (): ImportResultSummary => ({
  createdCustomers: 0,
  enrichedCustomers: 0,
  updatedCustomers: 0,
  createdTickets: 0,
  updatedTickets: 0,
  revokedTickets: 0,
  restoredTickets: 0,
  transferredTickets: 0,
  skippedRows: 0,
  failedRows: 0,
});

interface ImportContext {
  id: string;
  eventId: string;
  uploadedById: string;
  source: 'SPREADSHEET' | 'EDUZZ';
  options: ImportOptions;
}

interface RowOutcome {
  result: 'CREATED' | 'UPDATED' | 'SKIPPED' | 'FAILED';
  customerId: string | null;
  ticketId: string | null;
  failure?: string;
}

/**
 * Processamento em segundo plano da importação confirmada (docs/04 §4.2):
 * lotes transacionais com trava consultiva por evento, reavaliação de cada linha contra o estado ATUAL do banco,
 * batimento (heartbeat) a cada lote e retomada das importações interrompidas.
 */
@Injectable()
export class ImportProcessorService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ImportProcessorService.name);
  private readonly running = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tokens: TicketTokenService,
  ) {}

  onApplicationBootstrap(): void {
    void this.recoverStale();
    this.timer = setInterval(() => void this.recoverStale(), RECOVERY_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Retoma importações PROCESSING sem batimento recente, a partir das linhas ainda sem resultado. */
  async recoverStale(): Promise<void> {
    try {
      const limit = new Date(Date.now() - STALE_HEARTBEAT_MS);
      const stale = await this.prisma.import.findMany({
        where: { status: 'PROCESSING', OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: limit } }] },
        select: { id: true },
      });
      for (const item of stale) {
        // Reivindica por compare-and-set: só uma instância retoma a importação.
        const claimed = await this.prisma.import.updateMany({
          where: { id: item.id, status: 'PROCESSING', OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: limit } }] },
          data: { heartbeatAt: new Date() },
        });
        if (claimed.count === 1) this.start(item.id);
      }
    } catch (error) {
      this.logger.warn(`Falha ao verificar importações interrompidas: ${error instanceof Error ? error.name : 'erro'}`);
    }
  }

  /** Dispara o processamento sem bloquear quem chamou. */
  start(importId: string): void {
    void this.run(importId);
  }

  async run(importId: string): Promise<void> {
    if (this.running.has(importId)) return;
    this.running.add(importId);
    try {
      await this.process(importId);
    } catch (error) {
      this.logger.error(`Importação ${importId} falhou: ${error instanceof Error ? error.name : 'erro'}`);
      await this.fail(importId);
    } finally {
      this.running.delete(importId);
    }
  }

  private async process(importId: string): Promise<void> {
    const entity = await this.prisma.import.findUnique({ where: { id: importId } });
    if (entity?.status !== 'PROCESSING') return;
    const ctx: ImportContext = {
      id: entity.id,
      eventId: entity.eventId,
      uploadedById: entity.uploadedById,
      source: entity.source as ImportContext['source'],
      options: importOptionsSchema.parse(entity.options),
    };
    let counters = entity.result ? importResultSummarySchema.parse(entity.result) : emptyResultSummary();

    for (;;) {
      const step = await this.prisma.$transaction(
        async (tx) => {
          // Importações concorrentes do mesmo evento se enfileiram (a trava cai no fim da transação).
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`import-event:${ctx.eventId}`}))`;
          // Lote e contadores são lidos DEPOIS da trava: duas instâncias nunca reprocessam as mesmas linhas.
          const current = await tx.import.findUnique({ where: { id: importId }, select: { status: true, result: true } });
          if (current?.status !== 'PROCESSING') return { done: true, next: counters };
          const batch = await tx.importRow.findMany({
            where: { importId, result: null, analysis: { not: null } },
            orderBy: { rowNumber: 'asc' },
            take: BATCH_SIZE,
            select: { id: true, rowNumber: true, analysis: true, data: true },
          });
          if (batch.length === 0) return { done: true, next: counters };
          const next = current.result ? importResultSummarySchema.parse(current.result) : emptyResultSummary();
          for (const row of batch) {
            const outcome = await this.processRowSafely(tx, ctx, row, next);
            await tx.importRow.update({
              where: { id: row.id },
              data: { result: outcome.result, customerId: outcome.customerId, ticketId: outcome.ticketId },
            });
            if (outcome.failure) {
              await tx.importError.create({
                data: {
                  importId,
                  importRowId: row.id,
                  rowNumber: row.rowNumber,
                  field: null,
                  code: 'PROCESSING_FAILED',
                  severity: 'ERROR',
                  message: outcome.failure.slice(0, 500),
                },
              });
            }
          }
          await tx.import.update({
            where: { id: importId },
            data: { processedRows: { increment: batch.length }, heartbeatAt: new Date(), result: next },
          });
          return { done: false, next };
        },
        { timeout: 120_000, maxWait: 30_000 },
      );
      counters = step.next;
      if (step.done) break;
    }

    const finished = await this.prisma.import.updateMany({
      where: { id: importId, status: 'PROCESSING' },
      data: { status: 'COMPLETED', finishedAt: new Date(), result: counters, errorMessage: null },
    });
    if (finished.count > 0) {
      await this.audit.record({
        action: 'import.completed',
        outcome: 'SUCCESS',
        actor: { userId: ctx.uploadedById, roles: ['ADMIN'] },
        entityType: 'import',
        entityId: importId,
        eventId: ctx.eventId,
        metadata: { ...counters },
      });
    }
  }

  private async fail(importId: string): Promise<void> {
    try {
      const failed = await this.prisma.import.updateMany({
        where: { id: importId, status: 'PROCESSING' },
        data: {
          status: 'FAILED',
          finishedAt: new Date(),
          errorMessage:
            'A importação foi interrompida por um erro inesperado. Os registros já gravados foram mantidos; revise o relatório e envie o arquivo novamente.',
        },
      });
      if (failed.count > 0) {
        const entity = await this.prisma.import.findUnique({ where: { id: importId }, select: { eventId: true, uploadedById: true } });
        await this.audit.record({
          action: 'import.failed',
          outcome: 'FAILURE',
          actor: { userId: entity?.uploadedById ?? null, roles: ['ADMIN'] },
          entityType: 'import',
          entityId: importId,
          eventId: entity?.eventId ?? null,
        });
      }
    } catch {
      /* sem ação: a retomada por batimento tentará novamente */
    }
  }

  /** Isola cada linha num SAVEPOINT: uma linha com erro não derruba o lote. */
  private async processRowSafely(
    tx: TxClient,
    ctx: ImportContext,
    row: { id: string; analysis: string | null; data: Prisma.JsonValue },
    counters: ImportResultSummary,
  ): Promise<RowOutcome> {
    await tx.$executeRawUnsafe('SAVEPOINT import_row');
    const local = { ...counters };
    try {
      const outcome = await this.processRow(tx, ctx, row, local);
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT import_row');
      Object.assign(counters, local);
      return outcome;
    } catch (error) {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT import_row');
      const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : error instanceof Error ? error.name : 'erro';
      this.logger.warn(`Linha de importação não gravada (${code})`);
      counters.failedRows += 1;
      return { result: 'FAILED', customerId: null, ticketId: null, failure: 'Não foi possível gravar esta linha. Corrija e envie novamente.' };
    }
  }

  private async processRow(
    tx: TxClient,
    ctx: ImportContext,
    row: { analysis: string | null; data: Prisma.JsonValue },
    counters: ImportResultSummary,
  ): Promise<RowOutcome> {
    const data = row.data as unknown as StoredRowData | null;
    if (ctx.options.mode === 'ENRICH') return this.processEnrichRow(tx, ctx, row, data, counters);
    if (!data?.document || row.analysis === 'INVALID' || row.analysis === 'DUPLICATE_IN_FILE') {
      counters.skippedRows += 1;
      return { result: 'SKIPPED', customerId: null, ticketId: null };
    }

    // REAVALIA contra o estado atual (não confia cegamente na análise).
    const customer = await tx.customer.findUnique({
      where: { document: data.document },
      select: { id: true, name: true, email: true, phone: true, phoneOriginal: true, company: true, jobTitle: true, revenueRange: true, employeeCount: true, companyDocument: true },
    });
    const byCode = data.externalTicketId
      ? await tx.ticket.findFirst({ where: { eventId: ctx.eventId, externalTicketId: data.externalTicketId }, select: ticketLookupSelect })
      : null;
    const customerTickets = customer
      ? await tx.ticket.findMany({ where: { eventId: ctx.eventId, customerId: customer.id }, orderBy: { id: 'asc' }, select: ticketLookupSelect })
      : [];
    const found = matchTicket(data, byCode, customerTickets);
    const ticket = found ? toExistingTicket(found) : null;
    const plan = decide({ data, options: ctx.options, customer, ticket });

    if (plan.analysis === 'INVALID') {
      counters.failedRows += 1;
      return {
        result: 'FAILED',
        customerId: customer?.id ?? null,
        ticketId: ticket?.id ?? null,
        failure: plan.issues.find((item) => item.severity === 'ERROR')?.message ?? 'A linha não pôde ser aplicada ao estado atual.',
      };
    }
    if (plan.analysis === 'UNCHANGED') {
      counters.skippedRows += 1;
      return { result: 'SKIPPED', customerId: customer?.id ?? null, ticketId: ticket?.id ?? null };
    }

    // Cliente: cria ou só preenche campos vazios.
    let customerId = customer?.id ?? null;
    if (plan.createCustomer) {
      const created = await tx.customer.create({
        data: {
          document: data.document,
          documentType: data.documentType ?? (data.document.length === 11 ? 'CPF' : 'CNPJ'),
          name: data.name,
          nameSearch: data.name ? normalizeSearchText(data.name) : '',
          email: data.email,
          phone: data.phone,
          phoneOriginal: data.phone,
          company: data.company,
          companySearch: data.company ? normalizeSearchText(data.company) : '',
          jobTitle: data.jobTitle,
          revenueRange: data.revenueRange,
          employeeCount: data.employeeCount,
          companyDocument: data.companyDocument,
        },
        select: { id: true },
      });
      customerId = created.id;
      counters.createdCustomers += 1;
    } else if (customerId && Object.keys(plan.customerFill).length > 0) {
      await tx.customer.update({
        where: { id: customerId },
        data: {
          ...plan.customerFill,
          ...(plan.customerFill.name ? { nameSearch: normalizeSearchText(plan.customerFill.name) } : {}),
          ...(plan.customerFill.company ? { companySearch: normalizeSearchText(plan.customerFill.company) } : {}),
        },
      });
      counters.updatedCustomers += 1;
    }
    if (!customerId) throw new Error('cliente ausente');

    const categoryName = plan.createTicket ? data.category : plan.ticketFill.category;
    const categoryId = categoryName ? await this.resolveCategory(tx, ctx.eventId, categoryName) : null;
    const actor = { userId: ctx.uploadedById, roles: ['ADMIN'] as const };
    const now = new Date();

    if (plan.createTicket) {
      const created = await tx.ticket.create({
        data: {
          eventId: ctx.eventId,
          customerId,
          categoryId,
          status: plan.createTicket.status,
          source: ctx.source,
          origin: data.origin ?? ctx.options.defaultOrigin,
          externalOrderId: data.orderId,
          externalTicketId: data.externalTicketId,
          externalQrId: data.externalQrId ?? null,
          holderName: data.name,
          holderNameSearch: data.name ? normalizeSearchText(data.name) : null,
          holderEmail: data.email,
          importId: ctx.id,
          ...(plan.createTicket.status === 'REVOKED'
            ? { revokedAt: now, revokedReason: 'Não autorizado na planilha importada', revokedImportId: ctx.id }
            : {}),
        },
        select: { id: true },
      });
      // §8.1: todo ingresso nasce com credencial, com ou sem conta.
      await this.tokens.issueForNewTicket(tx, created.id);
      counters.createdTickets += 1;
      return { result: 'CREATED', customerId, ticketId: created.id };
    }

    if (!ticket) throw new Error('ingresso ausente');
    const update: Prisma.TicketUncheckedUpdateInput = {};
    if (categoryId) update.categoryId = categoryId;
    if (plan.ticketFill.externalTicketId) update.externalTicketId = plan.ticketFill.externalTicketId;
    if (plan.ticketFill.externalQrId) update.externalQrId = plan.ticketFill.externalQrId;
    if (plan.ticketFill.externalOrderId) update.externalOrderId = plan.ticketFill.externalOrderId;
    if (plan.ticketFill.holderName) {
      update.holderName = plan.ticketFill.holderName;
      update.holderNameSearch = normalizeSearchText(plan.ticketFill.holderName);
    }
    if (plan.ticketFill.holderEmail) update.holderEmail = plan.ticketFill.holderEmail;
    if (plan.transfer) {
      // O QR do titular anterior deixa de valer.
      Object.assign(update, {
        customerId,
        tokenNonce: null,
        tokenHash: null,
        shortCodeHash: null,
        digitalIssuedAt: null,
        tokenVersion: { increment: 1 },
      });
      counters.transferredTickets += 1;
    }
    if (plan.revoke) {
      Object.assign(update, { status: 'REVOKED', revokedAt: now, revokedReason: 'Não autorizado na planilha importada', revokedImportId: ctx.id });
      counters.revokedTickets += 1;
    }
    if (plan.restore) {
      Object.assign(update, { status: 'PENDING', revokedAt: null, revokedReason: null, revokedById: null, revokedImportId: null });
      counters.restoredTickets += 1;
    }
    if (Object.keys(update).length > 0) {
      await tx.ticket.update({ where: { id: ticket.id }, data: update });
      counters.updatedTickets += 1;
    }
    const meta = { importId: ctx.id };
    if (plan.transfer) await this.audit.record({ action: 'ticket.transferred', outcome: 'SUCCESS', actor, entityType: 'ticket', entityId: ticket.id, eventId: ctx.eventId, metadata: meta }, tx);
    if (plan.revoke) await this.audit.record({ action: 'ticket.revoked', outcome: 'SUCCESS', actor, entityType: 'ticket', entityId: ticket.id, eventId: ctx.eventId, metadata: meta }, tx);
    if (plan.restore) await this.audit.record({ action: 'ticket.restored', outcome: 'SUCCESS', actor, entityType: 'ticket', entityId: ticket.id, eventId: ctx.eventId, metadata: meta }, tx);
    // Transferência: nova credencial para o novo titular (o nonce foi zerado). Restauração preserva a existente.
    if ((plan.restore || plan.transfer) && !plan.revoke) await this.tokens.issue(tx, ticket.id);
    return { result: 'UPDATED', customerId, ticketId: ticket.id };
  }

  /** ENRICH: completa o participante cruzado (ou cria, com createMissing). Reavalia contra o banco. */
  private async processEnrichRow(
    tx: TxClient,
    ctx: ImportContext,
    row: { analysis: string | null },
    data: StoredRowData | null,
    counters: ImportResultSummary,
  ): Promise<RowOutcome> {
    if (!data || row.analysis === 'INVALID' || row.analysis === 'DUPLICATE_IN_FILE' || row.analysis === 'NOT_MATCHED') {
      counters.skippedRows += 1;
      return { result: 'SKIPPED', customerId: null, ticketId: null };
    }
    const index = await loadCustomerIndex(tx, [data]);
    const plan = decideEnrich({ data, options: ctx.options, index });
    const now = new Date();

    if (plan.create && data.document) {
      const created = await tx.customer.create({
        data: {
          document: data.document,
          documentType: data.documentType ?? (data.document.length === 11 ? 'CPF' : 'CNPJ'),
          name: data.name,
          nameSearch: data.name ? normalizeSearchText(data.name) : '',
          email: data.email,
          phone: data.phone,
          phoneOriginal: data.phone,
          company: data.company,
          companySearch: data.company ? normalizeSearchText(data.company) : '',
          jobTitle: data.jobTitle,
          revenueRange: data.revenueRange,
          employeeCount: data.employeeCount,
          companyDocument: data.companyDocument,
          enrichedAt: now,
        },
        select: { id: true },
      });
      const categoryId = data.category ? await this.resolveCategory(tx, ctx.eventId, data.category) : null;
      const ticket = await tx.ticket.create({
        data: { eventId: ctx.eventId, customerId: created.id, categoryId, status: 'PENDING', source: 'TYPEFORM', origin: data.origin ?? ctx.options.defaultOrigin, importId: ctx.id },
        select: { id: true },
      });
      await this.tokens.issueForNewTicket(tx, ticket.id);
      counters.createdCustomers += 1;
      counters.createdTickets += 1;
      return { result: 'CREATED', customerId: created.id, ticketId: ticket.id };
    }
    if (!plan.customer || plan.analysis === 'NOT_MATCHED') {
      counters.skippedRows += 1;
      return { result: 'SKIPPED', customerId: null, ticketId: null };
    }
    if (plan.analysis === 'UNCHANGED') {
      counters.skippedRows += 1;
      return { result: 'SKIPPED', customerId: plan.customer.id, ticketId: null };
    }
    await tx.customer.update({
      where: { id: plan.customer.id },
      data: {
        ...plan.fill,
        ...(plan.fill.name ? { nameSearch: normalizeSearchText(plan.fill.name) } : {}),
        ...plan.set,
        ...(plan.set.company ? { companySearch: normalizeSearchText(plan.set.company) } : {}),
        enrichedAt: now,
        ...(plan.markForReview ? { needsReview: true, reviewReason: 'Cruzado com o Typeform apenas pelo nome' } : {}),
      },
    });
    counters.enrichedCustomers += 1;
    counters.updatedCustomers += 1;
    return { result: 'UPDATED', customerId: plan.customer.id, ticketId: null };
  }

  private async resolveCategory(tx: TxClient, eventId: string, name: string): Promise<string> {
    const nameKey = normalizeKey(name).slice(0, 80);
    const category = await tx.ticketCategory.upsert({
      where: { eventId_nameKey: { eventId, nameKey } },
      create: { eventId, name: name.slice(0, 80), nameKey },
      update: {},
      select: { id: true },
    });
    return category.id;
  }
}
