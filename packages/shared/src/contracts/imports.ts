import { z } from 'zod';
import {
  authorizationValueSchema,
  documentTypeSchema,
  importFileTypeSchema,
  importRowAnalysisSchema,
  importRowResultSchema,
  importStatusSchema,
  importModeSchema,
  issueSeveritySchema,
  ticketOriginSchema,
  ticketSourceSchema,
} from '../enums.js';
import { idSchema, isoDateTimeSchema } from '../fields.js';
import { pageQuerySchema, paginatedSchema } from '../pagination.js';

/**
 * IMPORTAÇÃO DE PLANILHAS (F3) — somente ADMIN. /painel/importacoes.
 *
 * Dois modos (options.mode):
 *   TICKETS = base de ingressos (Eduzz): cria/atualiza participantes e ingressos (chave: código do ingresso; depois CPF).
 *             Reimportar não duplica. Guarda telefone original (primeira importação) e atual.
 *   ENRICH  = dados complementares (Typeform): só completa participantes existentes, cruzando por CPF; sem CPF, por
 *             e-mail; por último, por nome completo (marca needsReview + aviso MATCHED_BY_NAME). Linha sem
 *             correspondência = NOT_MATCHED (vai para o relatório; createMissing=true cria participante + ingresso).
 * Relatório de inconsistências: CPF duplicado, telefone inválido, sem tipo de ingresso, nome sem sobrenome.
 *
 *   POST /imports                  multipart/form-data: file (obrigatório), eventId?, sheetName?
 *                                  → 201 Import (status UPLOADED, com colunas e mapeamento sugerido)
 *   GET  /imports                  → Paginated<ImportListItem>
 *   GET  /imports/:id              → Import
 *   PUT  /imports/:id/mapping      SetImportMappingRequest → Import (status VALIDATED, com `analysis`)
 *   GET  /imports/:id/rows         → Paginated<ImportRow>  (prévia e relatório linha a linha)
 *   GET  /imports/:id/report.csv   → text/csv  (linhas com erro/aviso; células neutralizadas contra fórmulas)
 *   POST /imports/:id/confirm      → 202 Import (status PROCESSING; acompanhe por GET /imports/:id)
 *   POST /imports/:id/cancel       → Import (status CANCELED; só antes da confirmação)
 *
 * As colunas são referenciadas pelo ÍNDICE (base 0) na planilha — cabeçalhos podem se repetir ou faltar.
 */

export const IMPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 50_000;
export const IMPORT_MAX_COLUMNS = 60;
export const IMPORT_ACCEPTED_EXTENSIONS = ['.xlsx', '.csv'] as const;

/** Campos de destino que uma coluna da planilha pode alimentar. */
export const IMPORT_TARGET_FIELDS = [
  'document',
  'name',
  'email',
  'phone',
  'orderId',
  'externalTicketId',
  'externalQrId',
  'category',
  'authorization',
  'origin',
  'company',
  'jobTitle',
  'revenueRange',
  'employeeCount',
  'companyDocument',
] as const;
export const importTargetFieldSchema = z.enum(IMPORT_TARGET_FIELDS);
export type ImportTargetField = z.infer<typeof importTargetFieldSchema>;

export const IMPORT_FIELD_LABELS: Record<ImportTargetField, string> = {
  document: 'CPF/CNPJ',
  name: 'Nome completo ou razão social',
  email: 'E-mail',
  phone: 'Telefone',
  orderId: 'Número do pedido',
  externalTicketId: 'Identificador do ingresso (Eduzz)',
  externalQrId: 'QR da Eduzz (UUID do participante)',
  category: 'Tipo de ingresso (VIP, Gold, Silver)',
  authorization: 'Situação de autorização',
  origin: 'Origem (venda ou cortesia)',
  company: 'Empresa',
  jobTitle: 'Cargo',
  revenueRange: 'Faturamento',
  employeeCount: 'Colaboradores',
  companyDocument: 'CNPJ da empresa',
};

/** TICKETS: o documento é indispensável. ENRICH: precisa de ao menos um entre documento, e-mail e nome. */
export const IMPORT_REQUIRED_FIELDS: readonly ImportTargetField[] = ['document'];
export const IMPORT_ENRICH_MATCH_FIELDS: readonly ImportTargetField[] = ['document', 'email', 'name'];

const columnIndexSchema = z.number().int().min(0).max(IMPORT_MAX_COLUMNS - 1);
const optionalColumnSchema = columnIndexSchema.nullable().optional();

export const importMappingSchema = z
  .object({
    /** Obrigatório no modo TICKETS (conferido em setImportMappingRequestSchema). */
    document: optionalColumnSchema,
    name: optionalColumnSchema,
    email: optionalColumnSchema,
    phone: optionalColumnSchema,
    orderId: optionalColumnSchema,
    externalTicketId: optionalColumnSchema,
    externalQrId: optionalColumnSchema,
    category: optionalColumnSchema,
    authorization: optionalColumnSchema,
    origin: optionalColumnSchema,
    company: optionalColumnSchema,
    jobTitle: optionalColumnSchema,
    revenueRange: optionalColumnSchema,
    employeeCount: optionalColumnSchema,
    companyDocument: optionalColumnSchema,
  })
  .refine(
    (mapping) => {
      const used = Object.values(mapping).filter((value): value is number => typeof value === 'number');
      return new Set(used).size === used.length;
    },
    { error: 'Uma mesma coluna não pode alimentar dois campos' },
  );
export type ImportMapping = z.infer<typeof importMappingSchema>;

export const importOptionsSchema = z.object({
  mode: importModeSchema.default('TICKETS'),
  /** Origem atribuída aos ingressos criados por esta importação. */
  source: ticketSourceSchema.default('SPREADSHEET'),
  /** Origem (venda/cortesia) usada quando a planilha não tem a coluna ou a célula está vazia. */
  defaultOrigin: ticketOriginSchema.default('SALE'),
  /**
   * Classificação de cada valor distinto da coluna de origem (chave normalizada com normalizeKey → SALE/COURTESY).
   * Sem classificação, "cortesia" e "convite" viram COURTESY; o resto, defaultOrigin.
   */
  originValues: z.record(z.string().max(120), ticketOriginSchema).optional(),
  /** Só ENRICH: linha sem correspondência cria participante + ingresso (precisa de documento). */
  createMissing: z.boolean().default(false),
  /** Categoria usada quando a planilha não tem coluna de categoria ou a célula está vazia. */
  defaultCategory: z
    .string()
    .trim()
    .max(80, 'Categoria muito longa')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional(),
  /**
   * Classificação de cada valor distinto da coluna de situação.
   * Chave: valor da célula normalizado com `normalizeKey`. Valores não classificados tornam a linha inválida.
   */
  authorizationValues: z.record(z.string().max(120), authorizationValueSchema).optional(),
  /** false = linhas de ingressos já existentes são ignoradas em vez de atualizadas. */
  updateExisting: z.boolean().default(true),
  /**
   * Mesmo código de ingresso externo com OUTRO CPF/CNPJ (ingresso transferido na origem):
   * false (padrão) = linha inválida (EXTERNAL_TICKET_CONFLICT); true = transfere o ingresso PENDENTE ao novo
   * titular, invalidando a credencial do anterior (aviso HOLDER_CHANGED, auditoria ticket.transferred).
   */
  allowHolderChange: z.boolean().default(false),
  /** Linha do cabeçalho (1 = primeira). null = arquivo sem cabeçalho (colunas viram "Coluna N"). */
  headerRow: z.number().int().min(1).max(20).nullable().default(1),
});
export type ImportOptions = z.infer<typeof importOptionsSchema>;
export type ImportOptionsInput = z.input<typeof importOptionsSchema>;

export const setImportMappingRequestSchema = z
  .object({
    mapping: importMappingSchema,
    options: importOptionsSchema.default({
      mode: 'TICKETS',
      source: 'SPREADSHEET',
      defaultOrigin: 'SALE',
      createMissing: false,
      updateExisting: true,
      allowHolderChange: false,
      headerRow: 1,
    }),
  })
  .refine((data) => data.options.mode !== 'TICKETS' || typeof data.mapping.document === 'number', {
    path: ['mapping', 'document'],
    error: 'Escolha a coluna do CPF/CNPJ',
  })
  .refine(
    (data) =>
      data.options.mode !== 'ENRICH' ||
      IMPORT_ENRICH_MATCH_FIELDS.some((field) => typeof data.mapping[field] === 'number'),
    { path: ['mapping'], error: 'Escolha ao menos a coluna do CPF, do e-mail ou do nome para cruzar com a base' },
  );
export type SetImportMappingRequest = z.infer<typeof setImportMappingRequestSchema>;
export type SetImportMappingInput = z.input<typeof setImportMappingRequestSchema>;

/** Perfil de uma coluna do arquivo, calculado no envio (alimenta a tela de mapeamento). */
export const importColumnSchema = z.object({
  index: z.number().int(),
  /** Cabeçalho como está no arquivo ("Coluna N" quando vazio). */
  header: z.string(),
  /** Até 5 valores de exemplo não vazios. */
  samples: z.array(z.string()),
  filledCount: z.number().int(),
  /** Valores distintos (com contagem) quando a coluna tem poucos valores diferentes; senão null. */
  distinctValues: z
    .array(
      z.object({
        value: z.string(),
        count: z.number().int(),
        /** Classificação sugerida caso a coluna seja usada como situação de autorização. */
        suggestion: authorizationValueSchema.nullable(),
      }),
    )
    .nullable(),
  /** Campo de destino detectado automaticamente (por cabeçalho e conteúdo). */
  suggestedField: importTargetFieldSchema.nullable(),
});
export type ImportColumn = z.infer<typeof importColumnSchema>;

/** Totais da análise (simulação) — o que ACONTECERÁ se a importação for confirmada. */
export const importAnalysisSummarySchema = z.object({
  /** ENRICH: correspondências por CPF, por e-mail e por nome (estas marcadas para revisão) e sem correspondência. */
  matchedByDocument: z.number().int(),
  matchedByEmail: z.number().int(),
  matchedByName: z.number().int(),
  notMatched: z.number().int(),
  newCustomers: z.number().int(),
  newTickets: z.number().int(),
  updates: z.number().int(),
  unchanged: z.number().int(),
  duplicatesInFile: z.number().int(),
  invalid: z.number().int(),
  rowsWithWarnings: z.number().int(),
  /** Clientes (novos ou existentes) sem e-mail, telefone nem pedido: não poderão fazer o primeiro acesso (seguem credenciáveis na porta). */
  withoutProof: z.number().int(),
  /** Ingressos PENDENTES que esta importação tornará não autorizados — exigem confirmação reforçada. */
  revocations: z.number().int(),
  /** Ingressos não autorizados (por importação anterior) que voltarão a ser autorizados. */
  restorations: z.number().int(),
  /** Ingressos que mudarão de titular (allowHolderChange). */
  holderChanges: z.number().int(),
  errorCount: z.number().int(),
  warningCount: z.number().int(),
});
export type ImportAnalysisSummary = z.infer<typeof importAnalysisSummarySchema>;

/** Totais do processamento — o que de fato ACONTECEU. */
export const importResultSummarySchema = z.object({
  createdCustomers: z.number().int(),
  updatedCustomers: z.number().int(),
  createdTickets: z.number().int(),
  updatedTickets: z.number().int(),
  revokedTickets: z.number().int(),
  restoredTickets: z.number().int(),
  transferredTickets: z.number().int(),
  /** ENRICH: participantes completados com dados do Typeform. */
  enrichedCustomers: z.number().int(),
  skippedRows: z.number().int(),
  failedRows: z.number().int(),
});
export type ImportResultSummary = z.infer<typeof importResultSummarySchema>;

const importBaseSchema = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  fileName: z.string(),
  fileType: importFileTypeSchema,
  fileSizeBytes: z.number().int(),
  source: ticketSourceSchema,
  mode: importModeSchema,
  status: importStatusSchema,
  totalRows: z.number().int(),
  analysis: importAnalysisSummarySchema.nullable(),
  result: importResultSummarySchema.nullable(),
  uploadedBy: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: isoDateTimeSchema,
  startedAt: isoDateTimeSchema.nullable(),
  finishedAt: isoDateTimeSchema.nullable(),
});

export const importListItemSchema = importBaseSchema;
export type ImportListItem = z.infer<typeof importListItemSchema>;

export const importSchema = importBaseSchema.extend({
  /** Planilha (aba) lida; null para CSV. */
  sheetName: z.string().nullable(),
  /** Abas disponíveis no XLSX (para reenviar escolhendo outra). */
  sheetNames: z.array(z.string()),
  columns: z.array(importColumnSchema),
  /** Mapeamento sugerido pela detecção automática (campos sem sugestão ficam null). */
  suggestedMapping: z.record(importTargetFieldSchema, z.number().int().nullable()),
  mapping: importMappingSchema.nullable(),
  options: importOptionsSchema.nullable(),
  /** Progresso do processamento (status PROCESSING). */
  progress: z.object({ processed: z.number().int(), total: z.number().int() }),
  /** Importação anterior com exatamente o mesmo arquivo, se houver (aviso de reenvio). */
  duplicateOfImportId: z.uuid().nullable(),
  /** Mensagem amigável quando status = FAILED. */
  errorMessage: z.string().nullable(),
});
export type Import = z.infer<typeof importSchema>;

export const listImportsQuerySchema = pageQuerySchema.extend({
  status: importStatusSchema.optional(),
  eventId: idSchema.optional(),
});
export type ListImportsQuery = z.infer<typeof listImportsQuerySchema>;
export type ListImportsInput = z.input<typeof listImportsQuerySchema>;

export const importListResponseSchema = paginatedSchema(importListItemSchema);
export type ImportListResponse = z.infer<typeof importListResponseSchema>;

/** Códigos de ocorrência por linha (coluna import_errors.code). */
export const IMPORT_ISSUE_CODES = [
  'DOCUMENT_MISSING',
  'DOCUMENT_INVALID',
  'DOCUMENT_ZERO_PADDED',
  'NAME_MISSING',
  'NAME_DIFFERS',
  'EMAIL_INVALID',
  'PHONE_INVALID',
  'AUTHORIZATION_UNKNOWN',
  'DUPLICATE_IN_FILE',
  'EXTERNAL_TICKET_CONFLICT',
  'ALREADY_VALIDATED',
  'PROOF_MISSING',
  'ADDITIONAL_TICKET',
  'HOLDER_CHANGED',
  'REVOKED_MANUALLY',
  'VALUE_SANITIZED',
  'VALUE_TOO_LONG',
  'PROCESSING_FAILED',
  'MATCHED_BY_EMAIL',
  'MATCHED_BY_NAME',
  'NOT_MATCHED',
  'CATEGORY_MISSING',
  'NAME_WITHOUT_SURNAME',
  'COMPANY_DOCUMENT_INVALID',
] as const;
export const importIssueCodeSchema = z.enum(IMPORT_ISSUE_CODES);
export type ImportIssueCode = z.infer<typeof importIssueCodeSchema>;

export const importIssueSchema = z.object({
  field: importTargetFieldSchema.nullable(),
  code: importIssueCodeSchema,
  severity: issueSeveritySchema,
  message: z.string(),
});
export type ImportIssue = z.infer<typeof importIssueSchema>;

/** Dados normalizados de uma linha (o que será gravado). O documento sai mascarado. */
export const importRowDataSchema = z.object({
  name: z.string().nullable(),
  documentMasked: z.string().nullable(),
  documentType: documentTypeSchema.nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  orderId: z.string().nullable(),
  externalTicketId: z.string().nullable(),
  externalQrId: z.string().nullish(),
  category: z.string().nullable(),
  authorization: authorizationValueSchema.nullable(),
  origin: ticketOriginSchema.nullable(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  revenueRange: z.string().nullable(),
  employeeCount: z.string().nullable(),
  companyDocument: z.string().nullable(),
});
export type ImportRowData = z.infer<typeof importRowDataSchema>;

export const importRowSchema = z.object({
  id: z.uuid(),
  /** Número da linha na planilha (a linha de cabeçalho é a 1). */
  rowNumber: z.number().int(),
  /** Valores originais, na ordem das colunas. A coluna de documento vem mascarada. */
  raw: z.array(z.string()),
  data: importRowDataSchema.nullable(),
  /** null antes do mapeamento. */
  analysis: importRowAnalysisSchema.nullable(),
  /** null antes da confirmação. */
  result: importRowResultSchema.nullable(),
  issues: z.array(importIssueSchema),
});
export type ImportRow = z.infer<typeof importRowSchema>;

export const listImportRowsQuerySchema = pageQuerySchema.extend({
  analysis: importRowAnalysisSchema.optional(),
  result: importRowResultSchema.optional(),
  /** ERROR = só linhas com erro · WARNING = só linhas com aviso. */
  severity: issueSeveritySchema.optional(),
});
export type ListImportRowsQuery = z.infer<typeof listImportRowsQuerySchema>;
export type ListImportRowsInput = z.input<typeof listImportRowsQuerySchema>;

export const importRowListResponseSchema = paginatedSchema(importRowSchema);
export type ImportRowListResponse = z.infer<typeof importRowListResponseSchema>;
