import {
  type Import,
  type ImportListItem,
  type ImportRow,
  type ImportTargetField,
  IMPORT_TARGET_FIELDS,
  importAnalysisSummarySchema,
  importIssueSchema,
  importMappingSchema,
  importOptionsSchema,
  importResultSummarySchema,
  importSchema,
  maskDocument,
} from '@credenciador/shared';
import { z } from 'zod';
import type { Import as ImportEntity, ImportError, ImportRow as ImportRowEntity, User } from '../../generated/prisma/client.js';
import type { StoredRowData } from './import-rules.js';

export type ImportWithUser = ImportEntity & { uploadedBy: Pick<User, 'id' | 'name'> };
export type RowWithErrors = ImportRowEntity & { errors: ImportError[] };

const stringArraySchema = z.array(z.string());

function baseFields(entity: ImportWithUser): ImportListItem {
  return {
    id: entity.id,
    eventId: entity.eventId,
    fileName: entity.fileName,
    fileType: entity.fileType,
    fileSizeBytes: entity.fileSizeBytes,
    source: entity.source,
    mode: entity.mode,
    status: entity.status,
    totalRows: entity.totalRows,
    analysis: entity.analysis ? importAnalysisSummarySchema.parse(entity.analysis) : null,
    result: entity.result ? importResultSummarySchema.parse(entity.result) : null,
    uploadedBy: { id: entity.uploadedBy.id, name: entity.uploadedBy.name },
    createdAt: entity.createdAt.toISOString(),
    startedAt: entity.startedAt?.toISOString() ?? null,
    finishedAt: entity.finishedAt?.toISOString() ?? null,
  };
}

export const toImportListItem = baseFields;

export function toImport(entity: ImportWithUser, duplicateOfImportId: string | null = null): Import {
  const suggested = (entity.suggestedMapping ?? {}) as Record<string, number | null>;
  const suggestedMapping = Object.fromEntries(
    IMPORT_TARGET_FIELDS.map((field) => [field, suggested[field] ?? null]),
  ) as Record<ImportTargetField, number | null>;
  return {
    ...baseFields(entity),
    sheetName: entity.sheetName,
    sheetNames: stringArraySchema.parse(entity.sheetNames),
    columns: importSchema.shape.columns.parse(entity.columns),
    suggestedMapping,
    mapping: entity.mapping ? importMappingSchema.parse(entity.mapping) : null,
    options: entity.options ? importOptionsSchema.parse(entity.options) : null,
    progress: { processed: entity.processedRows, total: entity.rowsToProcess },
    duplicateOfImportId,
    errorMessage: entity.errorMessage,
  };
}

/** Linha da prévia: o documento SEMPRE sai mascarado (na coluna mapeada em `raw` e em `data`). */
export function toImportRow(row: RowWithErrors, documentColumn: number | null): ImportRow {
  const cells = stringArraySchema.parse(row.raw);
  const raw = cells.map((value, index) => (index === documentColumn && value !== '' ? maskDocument(value) : value));
  const stored = row.data as StoredRowData | null;
  return {
    id: row.id,
    rowNumber: row.rowNumber,
    raw,
    data: stored
      ? {
          name: stored.name,
          documentMasked: stored.document ? maskDocument(stored.document) : null,
          documentType: stored.documentType,
          email: stored.email,
          phone: stored.phone,
          orderId: stored.orderId,
          externalTicketId: stored.externalTicketId,
          externalQrId: stored.externalQrId ?? null,
          category: stored.category,
          authorization: stored.authorization,
          origin: stored.origin ?? null,
          company: stored.company ?? null,
          jobTitle: stored.jobTitle ?? null,
          revenueRange: stored.revenueRange ?? null,
          employeeCount: stored.employeeCount ?? null,
          companyDocument: stored.companyDocument ?? null,
        }
      : null,
    analysis: row.analysis,
    result: row.result,
    issues: row.errors.map((error) =>
      importIssueSchema.parse({ field: error.field, code: error.code, severity: error.severity, message: error.message }),
    ),
  };
}
