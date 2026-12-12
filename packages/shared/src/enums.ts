import { z } from 'zod';

/**
 * Enumerações do domínio do Mirante, compartilhadas entre API e PWA.
 * Os valores são idênticos aos enums do Prisma (apps/api/prisma/schema.prisma).
 * Identificadores em inglês; rótulos de interface em pt-BR (sem travessões) logo abaixo de cada enum.
 */

// ── Perfis da equipe ────────────────────────────────────────────────────────
/** Uma pessoa tem VÁRIOS perfis. O cliente não tem conta: é participante importado. */
export const ROLES = ['ADMIN', 'LEADER', 'CASHIER', 'SELLER', 'CREDENTIALER'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  LEADER: 'Líder',
  CASHIER: 'Caixa',
  SELLER: 'Vendedor',
  CREDENTIALER: 'Credenciador',
};

/** Público do comunicado (tela Comunicado: "Vendedores", "Caixa", "Credenciamento", "Líderes"). */
export const ROLE_AUDIENCE_LABELS: Record<Role, string> = {
  ADMIN: 'Admins',
  LEADER: 'Líderes',
  CASHIER: 'Caixa',
  SELLER: 'Vendedores',
  CREDENTIALER: 'Credenciamento',
};

/** Lista de perfis não vazia, sem repetição (cadastro da equipe). */
export const rolesSchema = z
  .array(roleSchema)
  .min(1, 'Escolha ao menos um perfil')
  .max(ROLES.length)
  .refine((roles) => new Set(roles).size === roles.length, { error: 'Perfil repetido' });

/**
 * Grupos de autorização usados em @Roles(...) e nos guardas de rota da PWA (docs/mirante/README.md §Permissões).
 * A regra é "qualquer um destes perfis".
 */
export const ROLE_GROUPS = {
  ALL_STAFF: ['ADMIN', 'LEADER', 'CASHIER', 'SELLER', 'CREDENTIALER'],
  /** Check-in por QR ou manual. */
  CHECKIN: ['CREDENTIALER', 'LEADER', 'ADMIN'],
  /** Ver ativos e ficha, editar telefone, WhatsApp, registrar pagamento, pedir cancelamento. */
  CLIENT_DESK: ['SELLER', 'CASHIER', 'LEADER', 'ADMIN'],
  /** Montar e fechar pedido com a própria tag. */
  SALES: ['SELLER', 'LEADER', 'ADMIN'],
  /** Venda sem credenciamento (pedido sem tag criado no caixa). */
  CASHIER_DESK: ['CASHIER', 'ADMIN'],
  /** Aprovar desconto e cancelamento. */
  APPROVERS: ['LEADER', 'ADMIN'],
  /** Minhas vendas. */
  MY_SALES: ['SELLER', 'LEADER', 'ADMIN'],
  /** Relatórios (líder: só do time). */
  REPORTS: ['LEADER', 'ADMIN'],
  ADMIN: ['ADMIN'],
} as const satisfies Record<string, readonly Role[]>;
export type RoleGroup = keyof typeof ROLE_GROUPS;

/** true se a pessoa tem ao menos um dos perfis aceitos. */
export function hasAnyRole(userRoles: readonly Role[], allowed: readonly Role[]): boolean {
  return userRoles.some((role) => allowed.includes(role));
}

export const USER_STATUSES = ['INVITED', 'ACTIVE', 'BLOCKED', 'DEACTIVATED'] as const;
export const userStatusSchema = z.enum(USER_STATUSES);
export type UserStatus = z.infer<typeof userStatusSchema>;

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  INVITED: 'Convidado',
  ACTIVE: 'Ativo',
  BLOCKED: 'Bloqueado',
  DEACTIVATED: 'Desativado',
};

// ── Documentos ──────────────────────────────────────────────────────────────
export const DOCUMENT_TYPES = ['CPF', 'CNPJ'] as const;
export const documentTypeSchema = z.enum(DOCUMENT_TYPES);
export type DocumentType = z.infer<typeof documentTypeSchema>;

// ── Eventos ─────────────────────────────────────────────────────────────────
export const EVENT_STATUSES = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;
export const eventStatusSchema = z.enum(EVENT_STATUSES);
export type EventStatus = z.infer<typeof eventStatusSchema>;

export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  DRAFT: 'Rascunho',
  ACTIVE: 'Ativo',
  ARCHIVED: 'Arquivado',
};

// ── Ingressos (participação) ────────────────────────────────────────────────
/** PENDING = sem check-in · VALIDATED = já teve check-in (em algum dia) · REVOKED = sem autorização. */
export const TICKET_STATUSES = ['PENDING', 'VALIDATED', 'REVOKED'] as const;
export const ticketStatusSchema = z.enum(TICKET_STATUSES);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  PENDING: 'Sem check-in',
  VALIDATED: 'Credenciado',
  REVOKED: 'Não autorizado',
};

/** Origem da autorização (planilha que criou o ingresso). */
export const TICKET_SOURCES = ['SPREADSHEET', 'EDUZZ', 'TYPEFORM', 'MANUAL'] as const;
export const ticketSourceSchema = z.enum(TICKET_SOURCES);
export type TicketSource = z.infer<typeof ticketSourceSchema>;

export const TICKET_SOURCE_LABELS: Record<TicketSource, string> = {
  SPREADSHEET: 'Planilha',
  EDUZZ: 'Eduzz',
  TYPEFORM: 'Typeform',
  MANUAL: 'Incluído no credenciamento',
};

/** Venda ou cortesia (selo na ficha). */
export const TICKET_ORIGINS = ['SALE', 'COURTESY'] as const;
export const ticketOriginSchema = z.enum(TICKET_ORIGINS);
export type TicketOrigin = z.infer<typeof ticketOriginSchema>;

export const TICKET_ORIGIN_LABELS: Record<TicketOrigin, string> = {
  SALE: 'Venda',
  COURTESY: 'Cortesia',
};

/** Faixa visual do selo de ingresso, derivada do nome da categoria (ticketTierFromCategory). */
export const TICKET_TIERS = ['VIP', 'GOLD', 'SILVER'] as const;
export const ticketTierSchema = z.enum(TICKET_TIERS);

/** Etiqueta do crachá: impressa ao confirmar o check-in, reimpressa no portão ou em lote pelo admin. */
export const BADGE_LABEL_PRINT_KINDS = ['CHECKIN', 'REPRINT', 'BATCH'] as const;
export const badgeLabelPrintKindSchema = z.enum(BADGE_LABEL_PRINT_KINDS);
export type BadgeLabelPrintKind = z.infer<typeof badgeLabelPrintKindSchema>;

/** Impressão remota (celular → computador do portão): só check-in ou reimpressão. */
export const PRINT_JOB_KINDS = ['CHECKIN', 'REPRINT'] as const;
export const printJobKindSchema = z.enum(PRINT_JOB_KINDS);
export type PrintJobKind = z.infer<typeof printJobKindSchema>;

/**
 * PENDING: na fila · PRINTING: um computador pegou e mandou para a QL-800 · PRINTED: o computador confirmou o envio
 * · FAILED: o computador não conseguiu imprimir · EXPIRED: ninguém pegou a tempo (PRINT_JOB_PENDING_TTL_SECONDS).
 */
export const PRINT_JOB_STATUSES = ['PENDING', 'PRINTING', 'PRINTED', 'FAILED', 'EXPIRED'] as const;
export const printJobStatusSchema = z.enum(PRINT_JOB_STATUSES);
export type PrintJobStatus = z.infer<typeof printJobStatusSchema>;
export type TicketTier = z.infer<typeof ticketTierSchema>;

export const TICKET_TIER_LABELS: Record<TicketTier, string> = {
  VIP: 'VIP',
  GOLD: 'Gold',
  SILVER: 'Silver',
};

/** De onde vieram os dados do participante (derivado: ingresso Eduzz e/ou enriquecimento Typeform). */
export const PARTICIPANT_DATA_SOURCES = ['EDUZZ', 'TYPEFORM', 'BOTH', 'SPREADSHEET'] as const;
export const participantDataSourceSchema = z.enum(PARTICIPANT_DATA_SOURCES);
export type ParticipantDataSource = z.infer<typeof participantDataSourceSchema>;

export const PARTICIPANT_DATA_SOURCE_LABELS: Record<ParticipantDataSource, string> = {
  EDUZZ: 'Eduzz',
  TYPEFORM: 'Typeform',
  BOTH: 'Eduzz e Typeform',
  SPREADSHEET: 'Planilha',
};

// ── Check-in ────────────────────────────────────────────────────────────────
/** Resultado de uma tentativa que chegou a um ingresso (linha em ticket_validations). */
export const VALIDATION_OUTCOMES = ['APPROVED', 'DUPLICATE', 'REVOKED'] as const;
export const validationOutcomeSchema = z.enum(VALIDATION_OUTCOMES);
export type ValidationOutcome = z.infer<typeof validationOutcomeSchema>;

export const VALIDATION_OUTCOME_LABELS: Record<ValidationOutcome, string> = {
  APPROVED: 'Check-in feito',
  DUPLICATE: 'Já fez check-in hoje',
  REVOKED: 'Sem autorização',
};

export const VALIDATION_METHODS = ['QR_NATIVE', 'QR_EXTERNAL', 'SHORT_CODE', 'MANUAL_SEARCH'] as const;
export const validationMethodSchema = z.enum(VALIDATION_METHODS);
export type ValidationMethod = z.infer<typeof validationMethodSchema>;

export const VALIDATION_METHOD_LABELS: Record<ValidationMethod, string> = {
  QR_NATIVE: 'QR Code',
  QR_EXTERNAL: 'QR do crachá',
  SHORT_CODE: 'Código digitado',
  MANUAL_SEARCH: 'Manual',
};

/** QR (nativo ou do crachá) conta como "QR"; código e busca contam como "manual" nos relatórios. */
export function isQrMethod(method: ValidationMethod): boolean {
  return method === 'QR_NATIVE' || method === 'QR_EXTERNAL';
}

export const CHECKIN_INCIDENT_KINDS = ['INVALID_QR', 'ALREADY_USED_TODAY', 'NOT_IN_BASE', 'DATA_CORRECTED'] as const;
export const checkinIncidentKindSchema = z.enum(CHECKIN_INCIDENT_KINDS);
export type CheckinIncidentKind = z.infer<typeof checkinIncidentKindSchema>;

export const CHECKIN_INCIDENT_KIND_LABELS: Record<CheckinIncidentKind, string> = {
  INVALID_QR: 'QR inválido',
  ALREADY_USED_TODAY: 'QR já usado hoje',
  NOT_IN_BASE: 'Pessoa fora da base',
  DATA_CORRECTED: 'Cadastro corrigido',
};

// ── Importações ─────────────────────────────────────────────────────────────
export const IMPORT_STATUSES = ['UPLOADED', 'VALIDATED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELED'] as const;
export const importStatusSchema = z.enum(IMPORT_STATUSES);
export type ImportStatus = z.infer<typeof importStatusSchema>;

export const IMPORT_STATUS_LABELS: Record<ImportStatus, string> = {
  UPLOADED: 'Aguardando mapeamento',
  VALIDATED: 'Pronta para confirmar',
  PROCESSING: 'Processando',
  COMPLETED: 'Concluída',
  FAILED: 'Falhou',
  CANCELED: 'Cancelada',
};

export const IMPORT_FILE_TYPES = ['XLSX', 'CSV'] as const;
export const importFileTypeSchema = z.enum(IMPORT_FILE_TYPES);
export type ImportFileType = z.infer<typeof importFileTypeSchema>;

/** TICKETS = base de ingressos (Eduzz) · ENRICH = dados complementares (Typeform), cruzados por CPF, e-mail e nome. */
export const IMPORT_MODES = ['TICKETS', 'ENRICH'] as const;
export const importModeSchema = z.enum(IMPORT_MODES);
export type ImportMode = z.infer<typeof importModeSchema>;

export const IMPORT_MODE_LABELS: Record<ImportMode, string> = {
  TICKETS: 'Base de ingressos (Eduzz)',
  ENRICH: 'Dados complementares (Typeform)',
};

/** Classificação de cada linha na análise (simulação) da importação. */
export const IMPORT_ROW_ANALYSES = [
  'NEW',
  'NEW_TICKET',
  'UPDATE',
  'UNCHANGED',
  'DUPLICATE_IN_FILE',
  'NOT_MATCHED',
  'INVALID',
] as const;
export const importRowAnalysisSchema = z.enum(IMPORT_ROW_ANALYSES);
export type ImportRowAnalysis = z.infer<typeof importRowAnalysisSchema>;

export const IMPORT_ROW_ANALYSIS_LABELS: Record<ImportRowAnalysis, string> = {
  NEW: 'Novo participante',
  NEW_TICKET: 'Novo ingresso (participante já cadastrado)',
  UPDATE: 'Atualização',
  UNCHANGED: 'Já cadastrado',
  DUPLICATE_IN_FILE: 'Duplicado na planilha',
  NOT_MATCHED: 'Sem correspondência na base',
  INVALID: 'Inválido',
};

/** Resultado de cada linha depois da confirmação. */
export const IMPORT_ROW_RESULTS = ['CREATED', 'UPDATED', 'SKIPPED', 'FAILED'] as const;
export const importRowResultSchema = z.enum(IMPORT_ROW_RESULTS);
export type ImportRowResult = z.infer<typeof importRowResultSchema>;

export const IMPORT_ROW_RESULT_LABELS: Record<ImportRowResult, string> = {
  CREATED: 'Criado',
  UPDATED: 'Atualizado',
  SKIPPED: 'Ignorado',
  FAILED: 'Falhou',
};

export const ISSUE_SEVERITIES = ['ERROR', 'WARNING'] as const;
export const issueSeveritySchema = z.enum(ISSUE_SEVERITIES);
export type IssueSeverity = z.infer<typeof issueSeveritySchema>;

/** Situação de autorização informada na planilha. */
export const AUTHORIZATION_VALUES = ['AUTHORIZED', 'REVOKED'] as const;
export const authorizationValueSchema = z.enum(AUTHORIZATION_VALUES);
export type AuthorizationValue = z.infer<typeof authorizationValueSchema>;

// ── Arquivos ────────────────────────────────────────────────────────────────
export const FILE_PURPOSES = ['USER_PHOTO', 'PAYMENT_RECEIPT', 'REFUND_RECEIPT', 'PRODUCT_LOGO'] as const;
export const filePurposeSchema = z.enum(FILE_PURPOSES);
export type FilePurpose = z.infer<typeof filePurposeSchema>;

// ── Vendas ──────────────────────────────────────────────────────────────────
export const PAYMENT_CONDITIONS = ['CASH', 'INSTALLMENTS'] as const;
export const paymentConditionSchema = z.enum(PAYMENT_CONDITIONS);
export type PaymentCondition = z.infer<typeof paymentConditionSchema>;

export const PAYMENT_CONDITION_LABELS: Record<PaymentCondition, string> = {
  CASH: 'À vista',
  INSTALLMENTS: 'Parcelado',
};

/** Status = estágio mais avançado. As datas do pedido contam a história (pago antes do formulário é possível). */
/**
 * PAYMENT_REVIEW: o pagamento quitou o saldo e aguarda a aprovação do líder do vendedor ou de um ADMIN
 * (approvals.ts). Só ao aprovar o pedido vira PAID (paid_at = hora da aprovação) e entra na meta e no ranking.
 */
export const ORDER_STATUSES = ['OPEN', 'CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW', 'PAID', 'CONTRACT_SIGNED', 'CANCELED'] as const;
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  OPEN: 'Aberto',
  CLOSED: 'Fechado',
  FORM_FILLED: 'Formulário preenchido',
  PAYMENT_REVIEW: 'Pago, aguardando aprovação',
  PAID: 'Pago',
  CONTRACT_SIGNED: 'Contrato assinado',
  CANCELED: 'Cancelado',
};

/** Pedidos que "seguram" o produto para o vendedor (bloqueio de segundo vendedor). */
export const CLAIMING_ORDER_STATUSES = ['CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW', 'PAID', 'CONTRACT_SIGNED'] as const satisfies readonly OrderStatus[];
/** Contam na meta, no ranking e no vendido individual (só depois da aprovação do pagamento: PAYMENT_REVIEW não conta). */
export const PAID_ORDER_STATUSES = ['PAID', 'CONTRACT_SIGNED'] as const satisfies readonly OrderStatus[];
/** Fila do caixa. */
export const AWAITING_PAYMENT_STATUSES = ['CLOSED', 'FORM_FILLED'] as const satisfies readonly OrderStatus[];

export const ORDER_CHANNELS = ['SELLER', 'CASHIER'] as const;
export const orderChannelSchema = z.enum(ORDER_CHANNELS);
export type OrderChannel = z.infer<typeof orderChannelSchema>;

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  SELLER: 'Vendedor',
  CASHIER: 'Venda sem credenciamento',
};

/** Situação de negociação do participante na lista de clientes (selo "Livre / Fechado com X / Pago"). */
export const NEGOTIATION_STATES = ['FREE', 'OPEN', 'CLOSED', 'PAID'] as const;
export const negotiationStateSchema = z.enum(NEGOTIATION_STATES);
export type NegotiationState = z.infer<typeof negotiationStateSchema>;

export const NEGOTIATION_STATE_LABELS: Record<NegotiationState, string> = {
  FREE: 'Livre para negociar',
  OPEN: 'Em negociação',
  CLOSED: 'Fechado',
  PAID: 'Pago',
};

export const PAYMENT_METHODS = ['PIX', 'CREDIT', 'DEBIT', 'TRANSFER', 'CASH'] as const;
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  PIX: 'Pix',
  CREDIT: 'Crédito',
  DEBIT: 'Débito',
  TRANSFER: 'Transferência',
  CASH: 'Dinheiro',
};

export const RECONCILIATION_STATUSES = ['REGISTERED', 'CHECKED', 'DIVERGENT'] as const;
export const reconciliationStatusSchema = z.enum(RECONCILIATION_STATUSES);
export type ReconciliationStatus = z.infer<typeof reconciliationStatusSchema>;

export const RECONCILIATION_STATUS_LABELS: Record<ReconciliationStatus, string> = {
  REGISTERED: 'Registrado',
  CHECKED: 'Conferido',
  DIVERGENT: 'Divergente',
};

export const APPROVAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'] as const;
export const approvalStatusSchema = z.enum(APPROVAL_STATUSES);
export type ApprovalStatus = z.infer<typeof approvalStatusSchema>;

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  PENDING: 'Aguardando aprovação',
  APPROVED: 'Aprovado',
  REJECTED: 'Recusado',
  WITHDRAWN: 'Retirado',
};

export const APPROVAL_KINDS = ['DISCOUNT', 'CANCELLATION', 'PAYMENT'] as const;
export const approvalKindSchema = z.enum(APPROVAL_KINDS);
export type ApprovalKind = z.infer<typeof approvalKindSchema>;

export const APPROVAL_KIND_LABELS: Record<ApprovalKind, string> = {
  DISCOUNT: 'Desconto',
  CANCELLATION: 'Cancelamento',
  PAYMENT: 'Pagamento',
};

export const CANCELLATION_KINDS = ['TOTAL', 'PARTIAL', 'EXCHANGE'] as const;
export const cancellationKindSchema = z.enum(CANCELLATION_KINDS);
export type CancellationKind = z.infer<typeof cancellationKindSchema>;

export const CANCELLATION_KIND_LABELS: Record<CancellationKind, string> = {
  TOTAL: 'Total',
  PARTIAL: 'Parcial',
  EXCHANGE: 'Troca',
};

// ── Comunicação ─────────────────────────────────────────────────────────────
/** Situação em que o modelo de WhatsApp é sugerido no topo (doc 09 do Mirante). */
export const TEMPLATE_SUGGESTIONS = [
  'NO_ORDER',
  'ORDER_OPEN',
  'ORDER_CLOSED',
  'FORM_REMINDER',
  'FORM_FILLED',
  'PAID',
  'SCARCITY',
  'POST_EVENT',
] as const;
export const templateSuggestionSchema = z.enum(TEMPLATE_SUGGESTIONS);
export type TemplateSuggestion = z.infer<typeof templateSuggestionSchema>;

export const TEMPLATE_SUGGESTION_LABELS: Record<TemplateSuggestion, string> = {
  NO_ORDER: 'Cliente sem pedido',
  ORDER_OPEN: 'Pedido aberto',
  ORDER_CLOSED: 'Pedido fechado',
  FORM_REMINDER: 'Fechado há 30 min sem formulário',
  FORM_FILLED: 'Formulário preenchido, sem pagamento',
  PAID: 'Pedido pago',
  SCARCITY: 'Oferta com validade ou vagas',
  POST_EVENT: 'Ativo que não comprou',
};

export const NOTICE_KINDS = [
  'SALE',
  'MILESTONE',
  'ANNOUNCEMENT',
  'FORM_FILLED',
  'APPROVAL_REQUESTED',
  'APPROVAL_DECIDED',
  'ORDER_CANCELED',
  'SYSTEM',
] as const;
export const noticeKindSchema = z.enum(NOTICE_KINDS);
export type NoticeKind = z.infer<typeof noticeKindSchema>;

export const NOTICE_KIND_LABELS: Record<NoticeKind, string> = {
  SALE: 'Venda',
  MILESTONE: 'Marco da meta',
  ANNOUNCEMENT: 'Comunicado',
  FORM_FILLED: 'Formulário preenchido',
  APPROVAL_REQUESTED: 'Pedido de aprovação',
  APPROVAL_DECIDED: 'Aprovação decidida',
  ORDER_CANCELED: 'Cancelamento',
  SYSTEM: 'Sistema',
};

export const ASSISTANT_ROLES = ['USER', 'ASSISTANT'] as const;
export const assistantRoleSchema = z.enum(ASSISTANT_ROLES);
export type AssistantRole = z.infer<typeof assistantRoleSchema>;

// ── Relatórios ──────────────────────────────────────────────────────────────
/**
 * Seletor Dia 20 / Dia 21 / Pós-evento / Consolidado. DAY1/DAY2 = events.days[0]/[1];
 * POST = dia seguinte ao último dia do evento até o fim da janela da meta; ALL = tudo.
 * O rótulo exibido usa a data real ("Dia 20"): ver periodLabel em periods.ts.
 */
export const REPORT_PERIODS = ['DAY1', 'DAY2', 'POST', 'ALL'] as const;
export const reportPeriodSchema = z.enum(REPORT_PERIODS);
export type ReportPeriod = z.infer<typeof reportPeriodSchema>;

export const RANKING_SORTS = ['VALUE', 'QUANTITY'] as const;
export const rankingSortSchema = z.enum(RANKING_SORTS);
export type RankingSort = z.infer<typeof rankingSortSchema>;

export const RANKING_SORT_LABELS: Record<RankingSort, string> = {
  VALUE: 'Por valor',
  QUANTITY: 'Por quantidade',
};

// ── Auditoria ───────────────────────────────────────────────────────────────
export const AUDIT_OUTCOMES = ['SUCCESS', 'FAILURE'] as const;
export const auditOutcomeSchema = z.enum(AUDIT_OUTCOMES);
export type AuditOutcome = z.infer<typeof auditOutcomeSchema>;

/** Catálogo fechado de ações auditadas (coluna audit_logs.action). Rótulos em contracts/audit.ts. */
export const AUDIT_ACTIONS = [
  // acesso
  'auth.login.success',
  'auth.login.failure',
  'auth.logout',
  'auth.session.revoked',
  'auth.password.changed',
  'auth.invite.accepted',
  'auth.invite.rejected',
  // equipe
  'user.created',
  'user.updated',
  'user.invited',
  'user.access_message.queued',
  'user.access_message.sent',
  'user.access_message.failed',
  'whatsapp.connection.updated',
  'whatsapp.connection.removed',
  'user.blocked',
  'user.unblocked',
  'user.deactivated',
  'user.reactivated',
  'user.batch_imported',
  'profile.updated',
  'profile.photo_updated',
  // participantes
  'customer.created',
  'customer.updated',
  'customer.document_revealed',
  'customer.phone_changed',
  'customer.updated_from_form',
  // ingressos e check-in
  'ticket.revoked',
  'ticket.restored',
  'ticket.reissued',
  'ticket.created_at_door',
  'ticket.transferred',
  'ticket.validation.approved',
  'ticket.validation.duplicate',
  'ticket.validation.rejected',
  'ticket.validation.invalid',
  'ticket.validation.lookup',
  'checkin.incident_recorded',
  'checkin.data_corrected',
  'checkin.label_printed',
  'checkin.label_batch_generated',
  // importação
  'import.uploaded',
  'import.mapped',
  'import.confirmed',
  'import.completed',
  'import.failed',
  'import.canceled',
  // evento, cardápio, cronograma
  'event.updated',
  'event.reset',
  'event.reset_baseline_set',
  'product.created',
  'product.updated',
  'product.deleted',
  'schedule.created',
  'schedule.updated',
  'schedule.deleted',
  // pedidos e pagamentos
  'order.created',
  'order.items_updated',
  'order.closed',
  'order.discarded',
  'order.form_submitted',
  'order.seller_changed',
  'order.contract_signed',
  'order.partner_changed',
  'order.second_seat_changed',
  'order.prices_changed',
  'order.form_link_renewed',
  'order.contract_data_revealed',
  'order.down_payment_confirmed',
  'order.sent_to_payment_review',
  'order.deleted',
  'payment.registered',
  'payment.approved',
  'payment.rejected',
  'payment.duplicate_confirmed',
  'payment.reconciled',
  'file.receipt_viewed',
  // aprovações
  'discount.requested',
  'discount.approved',
  'discount.rejected',
  'discount.withdrawn',
  'cancellation.requested',
  'cancellation.approved',
  'cancellation.rejected',
  'cancellation.withdrawn',
  'cancellation.refund_receipt_attached',
  // meta
  'goal.milestone_created',
  'goal.milestone_updated',
  'goal.milestone_deleted',
  'goal.milestone_reached',
  // comunicação
  'template.created',
  'template.updated',
  'announcement.created',
  'announcement.canceled',
  'assistant.knowledge_updated',
  // relatórios
  'report.exported',
] as const;
export const auditActionSchema = z.enum(AUDIT_ACTIONS);
export type AuditAction = z.infer<typeof auditActionSchema>;
