import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  type Import,
  type ImportAnalysisSummary,
  type ImportListResponse,
  type ImportMapping,
  type ImportOptions,
  type ImportRowListResponse,
  type ListImportRowsQuery,
  type ListImportsQuery,
  IMPORT_ENRICH_MATCH_FIELDS,
  IMPORT_MAX_COLUMNS,
  buildPaginated,
  importMappingSchema,
  importOptionsSchema,
  maskDocument,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from '../events/events.service.js';
import { decideEnrich, fullNameKey, loadCustomerIndex } from './enrich.js';
import { buildColumns } from './import-profile.js';
import { ImportProcessorService, emptyResultSummary } from './import-processor.service.js';
import { toImport, toImportListItem, toImportRow, type ImportWithUser } from './import-mappers.js';
import { decide, normalizeRow, type ExistingCustomer, type RowIssue, type StoredRowData } from './import-rules.js';
import { matchTicket, ticketLookupSelect, toExistingTicket, type TicketLookupRow } from './import-ticket-lookup.js';
import { readSpreadsheet } from './spreadsheet-reader.js';

const UPLOAD_LIMIT_PER_HOUR = 20;
const CHUNK = 2000;
const IN_CHUNK = 5000;

const userSelect = { select: { id: true, name: true } } as const;

const chunks = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

/** Neutraliza células que o Excel leria como fórmula. */
export const neutralizeCsvCell = (value: string): string => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
const csvCell = (value: string): string => {
  const safe = neutralizeCsvCell(value);
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
    private readonly rateLimit: RateLimitService,
    private readonly processor: ImportProcessorService,
  ) {}

  // ── Envio ────────────────────────────────────────────────────────────────

  async upload(
    file: Express.Multer.File,
    fields: { eventId?: string; sheetName?: string },
    user: AuthUser,
    request: Request,
  ): Promise<Import> {
    const limit = await this.rateLimit.consume(this.rateLimit.key('import:upload', user.id), {
      limit: UPLOAD_LIMIT_PER_HOUR,
      windowSeconds: 3600,
      blockSeconds: 0,
    });
    if (!limit.allowed) {
      throw new AppException('RATE_LIMITED', 429, 'Limite de envios de planilhas atingido. Tente novamente mais tarde.', {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const event = await this.events.resolve(fields.eventId);
    const parsed = await readSpreadsheet(file.buffer, file.originalname, fields.sheetName?.trim() || undefined);
    const { columns, suggestedMapping } = buildColumns(parsed.rows, parsed.columnCount, 1);
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const fileName = file.originalname.replace(/\p{Cc}/gu, '').slice(-255);

    const created = await this.prisma.$transaction(
      async (tx) => {
        const entity = await tx.import.create({
          data: {
            eventId: event.id,
            uploadedById: user.id,
            fileName,
            fileType: parsed.fileType,
            fileSizeBytes: file.size,
            fileSha256: sha256,
            sheetName: parsed.sheetName?.slice(0, 120) ?? null,
            sheetNames: parsed.sheetNames,
            columns,
            suggestedMapping,
            totalRows: Math.max(parsed.rows.length - 1, 0),
          },
          include: { uploadedBy: userSelect },
        });
        for (const part of chunks(parsed.rows, CHUNK)) {
          await tx.importRow.createMany({
            data: part.map((row) => ({ importId: entity.id, rowNumber: row.rowNumber, raw: row.cells })),
          });
        }
        await this.audit.record(
          {
            action: 'import.uploaded',
            outcome: 'SUCCESS',
            actor: { userId: user.id, roles: user.roles, label: user.name },
            entityType: 'import',
            entityId: entity.id,
            eventId: event.id,
            metadata: { fileType: parsed.fileType, sizeBytes: file.size, rows: parsed.rows.length - 1 },
            request,
          },
          tx,
        );
        return entity;
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
    return toImport(created, await this.findDuplicateOf(created));
  }

  private async findDuplicateOf(entity: ImportWithUser): Promise<string | null> {
    const previous = await this.prisma.import.findFirst({
      where: {
        eventId: entity.eventId,
        fileSha256: entity.fileSha256,
        id: { not: entity.id },
        status: { notIn: ['CANCELED', 'FAILED'] },
        createdAt: { lt: entity.createdAt },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    return previous?.id ?? null;
  }

  // ── Consulta ─────────────────────────────────────────────────────────────

  private async load(id: string): Promise<ImportWithUser> {
    const entity = await this.prisma.import.findUnique({ where: { id }, include: { uploadedBy: userSelect } });
    if (!entity) throw new AppException('NOT_FOUND', 404, 'Importação não encontrada.');
    return entity;
  }

  async get(id: string): Promise<Import> {
    const entity = await this.load(id);
    return toImport(entity, await this.findDuplicateOf(entity));
  }

  async list(query: ListImportsQuery): Promise<ImportListResponse> {
    const where: Prisma.ImportWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.eventId ? { eventId: query.eventId } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.import.count({ where }),
      this.prisma.import.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { uploadedBy: userSelect },
      }),
    ]);
    return buildPaginated(items.map(toImportListItem), total, query.page, query.pageSize);
  }

  private headerRowOf(entity: { options: Prisma.JsonValue }): number {
    const options = entity.options ? importOptionsSchema.safeParse(entity.options) : null;
    return options?.success ? (options.data.headerRow ?? 0) : 1;
  }

  private documentColumnOf(entity: { mapping: Prisma.JsonValue; suggestedMapping: Prisma.JsonValue }): number | null {
    const mapping = entity.mapping as { document?: number } | null;
    if (typeof mapping?.document === 'number') return mapping.document;
    const suggested = entity.suggestedMapping as { document?: number | null } | null;
    return typeof suggested?.document === 'number' ? suggested.document : null;
  }

  async rows(id: string, query: ListImportRowsQuery): Promise<ImportRowListResponse> {
    const entity = await this.load(id);
    const where: Prisma.ImportRowWhereInput = {
      importId: id,
      rowNumber: { gt: this.headerRowOf(entity) },
      ...(query.analysis ? { analysis: query.analysis } : {}),
      ...(query.result ? { result: query.result } : {}),
      ...(query.severity ? { errors: { some: { severity: query.severity } } } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.importRow.count({ where }),
      this.prisma.importRow.findMany({
        where,
        orderBy: { rowNumber: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { errors: { orderBy: [{ severity: 'asc' }, { code: 'asc' }] } },
      }),
    ]);
    const documentColumn = this.documentColumnOf(entity);
    return buildPaginated(items.map((row) => toImportRow(row, documentColumn)), total, query.page, query.pageSize);
  }

  /** Relatório CSV (; + UTF-8 com BOM): só linhas com erro ou aviso; células neutralizadas contra fórmulas. */
  async reportCsv(id: string): Promise<string> {
    await this.load(id);
    const header = ['Linha', 'Classificação', 'Resultado', 'Gravidade', 'Campo', 'Código', 'Mensagem', 'Nome', 'Documento (mascarado)'];
    const lines: string[] = ['﻿' + header.map(csvCell).join(';')];
    let cursor = 0;
    for (;;) {
      const page = await this.prisma.importRow.findMany({
        where: { importId: id, rowNumber: { gt: cursor }, errors: { some: {} } },
        orderBy: { rowNumber: 'asc' },
        take: 1000,
        include: { errors: { orderBy: [{ severity: 'asc' }, { code: 'asc' }] } },
      });
      if (page.length === 0) break;
      for (const row of page) {
        const data = row.data as StoredRowData | null;
        for (const error of row.errors) {
          lines.push(
            [
              String(row.rowNumber),
              row.analysis ?? '',
              row.result ?? '',
              error.severity === 'ERROR' ? 'Erro' : 'Aviso',
              error.field ?? '',
              error.code,
              error.message,
              data?.name ?? '',
              data?.document ? maskDocument(data.document) : '',
            ]
              .map(csvCell)
              .join(';'),
          );
        }
        cursor = row.rowNumber;
      }
    }
    return lines.join('\r\n') + '\r\n';
  }

  // ── Mapeamento e análise ─────────────────────────────────────────────────

  async setMapping(id: string, body: { mapping: unknown; options: unknown }, user: AuthUser, request: Request): Promise<Import> {
    const entity = await this.load(id);
    this.assertStatus(entity.status, ['UPLOADED', 'VALIDATED']);
    const mapping: ImportMapping = importMappingSchema.parse(body.mapping);
    const options: ImportOptions = importOptionsSchema.parse(body.options);
    const columnCount = (entity.columns as unknown[]).length;
    for (const column of Object.values(mapping)) {
      if (typeof column === 'number' && (column >= columnCount || column >= IMPORT_MAX_COLUMNS)) {
        throw new AppException('IMPORT_MAPPING_INVALID', 422, 'O mapeamento usa uma coluna que não existe na planilha.');
      }
    }
    if (options.mode === 'TICKETS' && typeof mapping.document !== 'number') {
      throw new AppException('IMPORT_MAPPING_INVALID', 422, 'Escolha a coluna do CPF/CNPJ.');
    }
    if (options.mode === 'ENRICH' && !IMPORT_ENRICH_MATCH_FIELDS.some((field) => typeof mapping[field] === 'number')) {
      throw new AppException('IMPORT_MAPPING_INVALID', 422, 'Escolha ao menos a coluna do CPF, do e-mail ou do nome para cruzar com a base.');
    }
    if (typeof mapping.authorization !== 'number' && options.authorizationValues && Object.keys(options.authorizationValues).length > 0) {
      options.authorizationValues = undefined;
    }

    const headerRow = options.headerRow ?? 0;
    const stored = await this.prisma.importRow.findMany({
      where: { importId: id },
      orderBy: { rowNumber: 'asc' },
      select: { id: true, rowNumber: true, raw: true },
    });
    const rawRows = stored.map((row) => ({ id: row.id, rowNumber: row.rowNumber, cells: row.raw as string[] }));
    const dataRows = rawRows.filter((row) => row.rowNumber > headerRow);
    const analyzed = await this.analyze(entity.eventId, dataRows, mapping, options);

    const rebuilt = options.headerRow === 1 ? null : buildColumns(rawRows, columnCount, options.headerRow ?? null);

    await this.prisma.$transaction(
      async (tx) => {
        const guard = await tx.import.updateMany({
          where: { id, status: { in: ['UPLOADED', 'VALIDATED'] } },
          data: {
            status: 'VALIDATED',
            mapping,
            options,
            source: options.source,
            totalRows: dataRows.length,
            analysis: analyzed.summary,
            ...(rebuilt ? { columns: rebuilt.columns, suggestedMapping: rebuilt.suggestedMapping } : {}),
          },
        });
        if (guard.count === 0) throw new AppException('IMPORT_INVALID_STATE', 409, 'Esta importação não pode mais ser alterada.');
        await tx.importError.deleteMany({ where: { importId: id } });
        for (const part of chunks(analyzed.results, 1000)) {
          await tx.$executeRaw`
            UPDATE import_rows AS r
            SET data = v.data::jsonb, analysis = v.analysis::"ImportRowAnalysis", result = NULL, customer_id = NULL, ticket_id = NULL
            FROM unnest(${part.map((item) => item.id)}::uuid[], ${part.map((item) => JSON.stringify(item.data))}::text[], ${part.map((item) => item.analysis)}::text[]) AS v(id, data, analysis)
            WHERE r.id = v.id`;
        }
        await tx.importRow.updateMany({ where: { importId: id, rowNumber: { lte: headerRow } }, data: { analysis: null, data: Prisma.DbNull } });
        const issues = analyzed.results.flatMap((item) =>
          item.issues.map((issue) => ({
            importId: id,
            importRowId: item.id,
            rowNumber: item.rowNumber,
            field: issue.field,
            code: issue.code,
            severity: issue.severity,
            message: issue.message.slice(0, 500),
          })),
        );
        for (const part of chunks(issues, CHUNK)) await tx.importError.createMany({ data: part });
        await this.audit.record(
          {
            action: 'import.mapped',
            outcome: 'SUCCESS',
            actor: { userId: user.id, roles: user.roles, label: user.name },
            entityType: 'import',
            entityId: id,
            eventId: entity.eventId,
            metadata: { ...analyzed.summary },
            request,
          },
          tx,
        );
      },
      { timeout: 180_000, maxWait: 30_000 },
    );
    return this.get(id);
  }

  /** Simulação: não grava nas tabelas de negócio. */
  private async analyze(
    eventId: string,
    rows: { id: string; rowNumber: number; cells: string[] }[],
    mapping: ImportMapping,
    options: ImportOptions,
  ): Promise<{
    summary: ImportAnalysisSummary;
    results: { id: string; rowNumber: number; data: StoredRowData; analysis: string; issues: RowIssue[] }[];
  }> {
    const normalized = rows.map((row) => ({ row, ...normalizeRow(row.cells, mapping, options) }));
    if (options.mode === 'ENRICH') return this.analyzeEnrich(normalized, options);

    // Estado atual do banco, em blocos.
    const docs = [...new Set(normalized.map((item) => item.data.document).filter((d): d is string => d !== null))];
    const exts = [...new Set(normalized.map((item) => item.data.externalTicketId).filter((e): e is string => e !== null))];
    const customers = new Map<string, ExistingCustomer>();
    for (const part of chunks(docs, IN_CHUNK)) {
      const found = await this.prisma.customer.findMany({
        where: { document: { in: part } },
        select: { id: true, document: true, name: true, email: true, phone: true, phoneOriginal: true, company: true, jobTitle: true, revenueRange: true, employeeCount: true, companyDocument: true },
      });
      for (const customer of found) customers.set(customer.document, customer);
    }
    const byExt = new Map<string, TicketLookupRow>();
    for (const part of chunks(exts, IN_CHUNK)) {
      const found = await this.prisma.ticket.findMany({ where: { eventId, externalTicketId: { in: part } }, select: ticketLookupSelect });
      for (const ticket of found) if (ticket.externalTicketId) byExt.set(ticket.externalTicketId, ticket);
    }
    // Todos os ingressos dos clientes do arquivo no evento (a chave de reconciliação de §8.2 olha qualquer ingresso do cliente).
    const byCustomer = new Map<string, TicketLookupRow[]>();
    for (const part of chunks([...customers.values()].map((c) => c.id), IN_CHUNK)) {
      const found = await this.prisma.ticket.findMany({ where: { eventId, customerId: { in: part } }, orderBy: { id: 'asc' }, select: ticketLookupSelect });
      for (const ticket of found) byCustomer.set(ticket.customerId, [...(byCustomer.get(ticket.customerId) ?? []), ticket]);
    }

    const seenKeys = new Map<string, number>();
    const extHolders = new Map<string, string>();
    const virtualCustomers = new Map<string, ExistingCustomer>();
    const ticketsPerDoc = new Map<string, number>();
    const summary: ImportAnalysisSummary = {
      matchedByDocument: 0, matchedByEmail: 0, matchedByName: 0, notMatched: 0,
      newCustomers: 0, newTickets: 0, updates: 0, unchanged: 0, duplicatesInFile: 0, invalid: 0, rowsWithWarnings: 0,
      withoutProof: 0, revocations: 0, restorations: 0, holderChanges: 0, errorCount: 0, warningCount: 0,
    };
    const results: { id: string; rowNumber: number; data: StoredRowData; analysis: string; issues: RowIssue[] }[] = [];

    for (const { row, data, issues } of normalized) {
      let analysis: string;
      const all: RowIssue[] = [...issues];
      const doc = data.document;
      if (issues.some((issue) => issue.severity === 'ERROR') || !doc) {
        analysis = 'INVALID';
      } else if (data.externalTicketId && extHolders.has(data.externalTicketId) && extHolders.get(data.externalTicketId) !== doc) {
        analysis = 'INVALID';
        all.push({ field: 'externalTicketId', code: 'EXTERNAL_TICKET_CONFLICT', severity: 'ERROR', message: 'Este código de ingresso aparece na planilha com outro CPF/CNPJ.' });
      } else {
        const key = data.externalTicketId ? `E:${data.externalTicketId}` : `D:${doc}|${data.orderId ?? ''}`;
        const first = seenKeys.get(key);
        if (first !== undefined) {
          analysis = 'DUPLICATE_IN_FILE';
          all.push({ field: null, code: 'DUPLICATE_IN_FILE', severity: 'WARNING', message: `Linha repetida: vale a primeira ocorrência (linha ${first}).` });
        } else {
          const dbCustomer = customers.get(doc) ?? null;
          const customer = dbCustomer ?? virtualCustomers.get(doc) ?? null;
          const customerTickets = dbCustomer ? (byCustomer.get(dbCustomer.id) ?? []) : [];
          const found = matchTicket(data, data.externalTicketId ? byExt.get(data.externalTicketId) : null, customerTickets);
          const plan = decide({ data, options, customer, ticket: found ? toExistingTicket(found) : null });
          analysis = plan.analysis;
          all.push(...plan.issues);
          if (plan.analysis !== 'INVALID') {
            seenKeys.set(key, row.rowNumber);
            if (data.externalTicketId) extHolders.set(data.externalTicketId, doc);
            if (!customer) virtualCustomers.set(doc, { id: '', name: data.name, email: data.email, phone: data.phone });
            const earlier = ticketsPerDoc.get(doc) ?? 0;
            if ((earlier > 0 || customerTickets.length > 0) && plan.createTicket) {
              all.push({ field: null, code: 'ADDITIONAL_TICKET', severity: 'WARNING', message: 'Este CPF/CNPJ terá mais de um ingresso neste evento: cada um será um ingresso distinto.' });
            }
            ticketsPerDoc.set(doc, earlier + 1);
            if (plan.revoke) summary.revocations += 1;
            if (plan.restore) summary.restorations += 1;
            if (plan.transfer) summary.holderChanges += 1;
          }
        }
      }
      if (analysis === 'NEW') summary.newCustomers += 1;
      if (analysis === 'NEW' || analysis === 'NEW_TICKET') summary.newTickets += 1;
      if (analysis === 'UPDATE') summary.updates += 1;
      if (analysis === 'UNCHANGED') summary.unchanged += 1;
      if (analysis === 'DUPLICATE_IN_FILE') summary.duplicatesInFile += 1;
      if (analysis === 'INVALID') summary.invalid += 1;
      if (all.some((issue) => issue.severity === 'WARNING')) summary.rowsWithWarnings += 1;
      summary.errorCount += all.filter((issue) => issue.severity === 'ERROR').length;
      summary.warningCount += all.filter((issue) => issue.severity === 'WARNING').length;
      results.push({ id: row.id, rowNumber: row.rowNumber, data, analysis, issues: all });
    }
    return { summary, results };
  }

  /** Simulação do modo ENRICH (Typeform): cruza com a base (CPF, e-mail, nome) e diz o que será completado. */
  private async analyzeEnrich(
    normalized: { row: { id: string; rowNumber: number }; data: StoredRowData; issues: RowIssue[] }[],
    options: ImportOptions,
  ): Promise<{
    summary: ImportAnalysisSummary;
    results: { id: string; rowNumber: number; data: StoredRowData; analysis: string; issues: RowIssue[] }[];
  }> {
    const index = await loadCustomerIndex(this.prisma, normalized.map((item) => item.data));
    const seen = new Map<string, number>();
    const summary: ImportAnalysisSummary = {
      matchedByDocument: 0, matchedByEmail: 0, matchedByName: 0, notMatched: 0,
      newCustomers: 0, newTickets: 0, updates: 0, unchanged: 0, duplicatesInFile: 0, invalid: 0, rowsWithWarnings: 0,
      withoutProof: 0, revocations: 0, restorations: 0, holderChanges: 0, errorCount: 0, warningCount: 0,
    };
    const results: { id: string; rowNumber: number; data: StoredRowData; analysis: string; issues: RowIssue[] }[] = [];
    for (const { row, data, issues } of normalized) {
      const all: RowIssue[] = [...issues];
      let analysis: string;
      if (issues.some((issue) => issue.severity === 'ERROR')) {
        analysis = 'INVALID';
      } else {
        const key = data.document ? `D:${data.document}` : data.email ? `E:${data.email}` : `N:${fullNameKey(data.name) ?? data.name ?? ''}`;
        const first = seen.get(key);
        if (first !== undefined) {
          analysis = 'DUPLICATE_IN_FILE';
          all.push({ field: data.document ? 'document' : null, code: 'DUPLICATE_IN_FILE', severity: 'WARNING', message: `${data.document ? 'CPF' : 'Registro'} repetido na planilha: vale a primeira ocorrência (linha ${first}).` });
        } else {
          seen.set(key, row.rowNumber);
          const plan = decideEnrich({ data, options, index });
          analysis = plan.analysis;
          all.push(...plan.issues);
          if (plan.matchedBy === 'DOCUMENT') summary.matchedByDocument += 1;
          if (plan.matchedBy === 'EMAIL') summary.matchedByEmail += 1;
          if (plan.matchedBy === 'NAME') summary.matchedByName += 1;
          if (analysis === 'NOT_MATCHED') summary.notMatched += 1;
          if (plan.create) summary.newTickets += 1;
        }
      }
      if (analysis === 'NEW') summary.newCustomers += 1;
      if (analysis === 'UPDATE') summary.updates += 1;
      if (analysis === 'UNCHANGED') summary.unchanged += 1;
      if (analysis === 'DUPLICATE_IN_FILE') summary.duplicatesInFile += 1;
      if (analysis === 'INVALID') summary.invalid += 1;
      if (all.some((issue) => issue.severity === 'WARNING')) summary.rowsWithWarnings += 1;
      summary.errorCount += all.filter((issue) => issue.severity === 'ERROR').length;
      summary.warningCount += all.filter((issue) => issue.severity === 'WARNING').length;
      results.push({ id: row.id, rowNumber: row.rowNumber, data, analysis, issues: all });
    }
    return { summary, results };
  }

  // ── Confirmação e cancelamento ───────────────────────────────────────────

  async confirm(id: string, user: AuthUser, request: Request): Promise<Import> {
    const entity = await this.load(id);
    this.assertStatus(entity.status, ['VALIDATED']);
    const total = await this.prisma.importRow.count({ where: { importId: id, analysis: { not: null } } });
    // Transição atômica: só uma confirmação vence.
    const now = new Date();
    let moved: { count: number };
    try {
      moved = await this.prisma.import.updateMany({
        where: { id, status: 'VALIDATED' },
        data: {
          status: 'PROCESSING',
          startedAt: now,
          heartbeatAt: now,
          processedRows: 0,
          rowsToProcess: total,
          result: emptyResultSummary(),
          errorMessage: null,
        },
      });
    } catch (error) {
      // Índice único: só uma importação PROCESSING por evento.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppException('IMPORT_INVALID_STATE', 409, 'Já existe uma importação em processamento para este evento. Aguarde terminar para confirmar esta.');
      }
      throw error;
    }
    if (moved.count === 0) {
      throw new AppException('IMPORT_INVALID_STATE', 409, 'Esta importação já foi confirmada ou não está pronta para confirmação.');
    }
    await this.audit.record({
      action: 'import.confirmed',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.name },
      entityType: 'import',
      entityId: id,
      eventId: entity.eventId,
      metadata: { rows: total },
      request,
    });
    this.processor.start(id);
    return this.get(id);
  }

  async cancel(id: string, user: AuthUser, request: Request): Promise<Import> {
    const entity = await this.load(id);
    this.assertStatus(entity.status, ['UPLOADED', 'VALIDATED']);
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.import.updateMany({
        where: { id, status: { in: ['UPLOADED', 'VALIDATED'] } },
        data: { status: 'CANCELED', finishedAt: new Date() },
      });
      if (moved.count === 0) throw new AppException('IMPORT_INVALID_STATE', 409, 'Esta importação não pode mais ser cancelada.');
      // Minimização de dados: a área de preparo de uma importação cancelada não tem mais utilidade.
      await tx.importRow.deleteMany({ where: { importId: id } });
      await this.audit.record(
        {
          action: 'import.canceled',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'import',
          entityId: id,
          eventId: entity.eventId,
          request,
        },
        tx,
      );
    });
    return this.get(id);
  }

  private assertStatus(current: string, allowed: string[]): void {
    if (!allowed.includes(current)) {
      throw new AppException('IMPORT_INVALID_STATE', 409, 'Esta ação não é possível na situação atual da importação.');
    }
  }
}
