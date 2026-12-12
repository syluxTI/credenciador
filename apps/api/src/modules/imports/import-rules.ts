import {
  type ImportIssue,
  type ImportMapping,
  type ImportOptions,
  type ImportRowData,
  normalizeKey,
  normalizeSearchText,
  recoverDocument,
} from '@credenciador/shared';
import { normalizePhone } from '../../core/phone.js';
import { sanitizeValue } from './import-profile.js';

/** Dados normalizados gravados em import_rows.data (aqui o documento está COMPLETO; a API mascara ao responder). */
export interface StoredRowData extends Omit<ImportRowData, 'documentMasked'> {
  document: string | null;
  /** false quando a coluna de situação não foi mapeada: não altera a situação de ingressos existentes (§8.3). */
  authorizationProvided?: boolean;
}

export type RowIssue = ImportIssue;
export type DecidedAnalysis = 'NEW' | 'NEW_TICKET' | 'UPDATE' | 'UNCHANGED' | 'INVALID' | 'NOT_MATCHED';

/** Campos complementares (Typeform) guardados no participante. */
export const ENRICH_FIELDS = ['company', 'jobTitle', 'revenueRange', 'employeeCount', 'companyDocument'] as const;
export type EnrichField = (typeof ENRICH_FIELDS)[number];
const ENRICH_LIMITS: Record<Exclude<EnrichField, 'companyDocument'>, number> = {
  company: 160,
  jobTitle: 120,
  revenueRange: 80,
  employeeCount: 40,
};

/** Origem (venda/cortesia) de uma célula: classificação do admin; sem ela, "cortesia/convite" = COURTESY. */
export function classifyOrigin(raw: string, options: ImportOptions): 'SALE' | 'COURTESY' {
  const key = normalizeKey(raw);
  if (key === '') return options.defaultOrigin;
  const classified = options.originValues?.[key];
  if (classified) return classified;
  return /\b(cortesia|convite|courtesy)\b/.test(key) ? 'COURTESY' : options.defaultOrigin;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const issue = (
  field: RowIssue['field'],
  code: RowIssue['code'],
  severity: RowIssue['severity'],
  message: string,
): RowIssue => ({ field, code, severity, message });

/** Normaliza uma linha crua conforme o mapeamento (valida e gera as ocorrências; não consulta o banco). */
export function normalizeRow(
  cells: string[],
  mapping: ImportMapping,
  options: ImportOptions,
): { data: StoredRowData; issues: RowIssue[] } {
  const issues: RowIssue[] = [];
  const read = (field: keyof ImportMapping): string => {
    const column = mapping[field];
    if (typeof column !== 'number') return '';
    const { value, changed } = sanitizeValue(cells[column] ?? '');
    if (changed) {
      issues.push(issue(field, 'VALUE_SANITIZED', 'WARNING', 'Um caractere inicial que poderia ser lido como fórmula foi removido.'));
    }
    return value;
  };

  // Documento
  let document: string | null = null;
  let documentType: StoredRowData['documentType'] = null;
  const enrich = options.mode === 'ENRICH';
  const rawDocument = read('document');
  if (rawDocument === '') {
    if (!enrich) issues.push(issue('document', 'DOCUMENT_MISSING', 'ERROR', 'CPF/CNPJ não informado.'));
  } else {
    const recovered = recoverDocument(rawDocument);
    if (!recovered) {
      // Complementar: o CPF digitado errado não impede o cruzamento por e-mail ou nome.
      issues.push(issue('document', 'DOCUMENT_INVALID', enrich ? 'WARNING' : 'ERROR', enrich ? 'CPF/CNPJ inválido: o cruzamento tentará e-mail e nome.' : 'CPF/CNPJ inválido.'));
    } else {
      document = recovered.document;
      documentType = recovered.type;
      if (recovered.recovered) {
        issues.push(issue('document', 'DOCUMENT_ZERO_PADDED', 'WARNING', 'Zeros à esquerda foram recompostos (a planilha guardou o documento como número).'));
      }
    }
  }

  // Nome
  let name: string | null = read('name') || null;
  if (name === null) {
    issues.push(issue('name', 'NAME_MISSING', 'WARNING', 'Nome não informado.'));
  } else if (name.length > 160) {
    name = name.slice(0, 160).trim();
    issues.push(issue('name', 'VALUE_TOO_LONG', 'WARNING', 'Nome muito longo: foi cortado em 160 caracteres.'));
  }
  if (name !== null && documentType !== 'CNPJ' && name.split(/\s+/).length < 2) {
    issues.push(issue('name', 'NAME_WITHOUT_SURNAME', 'WARNING', 'Nome sem sobrenome: confira o cadastro.'));
  }

  // E-mail
  let email: string | null = read('email').toLowerCase() || null;
  if (email !== null && (!EMAIL_RE.test(email) || email.length > 254)) {
    issues.push(issue('email', 'EMAIL_INVALID', 'WARNING', 'E-mail inválido: o campo foi ignorado.'));
    email = null;
  }

  // Telefone (só dígitos, com DDD; DDI opcional)
  const rawPhone = read('phone');
  let phone: string | null = null;
  if (rawPhone !== '') {
    // Mesma normalização da conferência do primeiro acesso (sem 0 de tronco nem DDI 55).
    phone = normalizePhone(rawPhone);
    if (!phone) issues.push(issue('phone', 'PHONE_INVALID', 'WARNING', 'Telefone inválido (informe com DDD): o campo foi ignorado.'));
  }

  // Identificadores (fazem parte da chave: não podem ser truncados)
  const orderId = read('orderId') || null;
  if (orderId !== null && orderId.length > 120) {
    issues.push(issue('orderId', 'VALUE_TOO_LONG', 'ERROR', 'Número do pedido com mais de 120 caracteres.'));
  }
  const externalQrId = read('externalQrId').toLowerCase() || null;
  if (externalQrId !== null && externalQrId.length > 64) {
    issues.push(issue('externalQrId', 'VALUE_TOO_LONG', 'ERROR', 'QR da Eduzz com mais de 64 caracteres.'));
  }
  const externalTicketId = read('externalTicketId') || null;
  if (externalTicketId !== null && externalTicketId.length > 200) {
    issues.push(issue('externalTicketId', 'VALUE_TOO_LONG', 'ERROR', 'Identificador do ingresso com mais de 200 caracteres.'));
  }

  // Categoria
  let category: string | null = read('category') || options.defaultCategory || null;
  if (category !== null && category.length > 80) {
    category = category.slice(0, 80).trim();
    issues.push(issue('category', 'VALUE_TOO_LONG', 'WARNING', 'Categoria muito longa: foi cortada em 80 caracteres.'));
  }
  if (category === null && (!enrich || options.createMissing)) {
    issues.push(issue('category', 'CATEGORY_MISSING', 'WARNING', 'Sem tipo de ingresso (VIP, Gold, Silver).'));
  }

  // Origem (venda ou cortesia)
  const origin: StoredRowData['origin'] = typeof mapping.origin === 'number' ? classifyOrigin(read('origin'), options) : null;

  // Campos complementares (empresa, cargo, faturamento, colaboradores, CNPJ da empresa)
  const extra: Record<EnrichField, string | null> = { company: null, jobTitle: null, revenueRange: null, employeeCount: null, companyDocument: null };
  for (const field of ENRICH_FIELDS) {
    const value = read(field);
    if (value === '') continue;
    if (field === 'companyDocument') {
      const recovered = recoverDocument(value);
      if (recovered?.type === 'CNPJ') extra.companyDocument = recovered.document;
      else issues.push(issue(field, 'COMPANY_DOCUMENT_INVALID', 'WARNING', 'CNPJ da empresa inválido: o campo foi ignorado.'));
      continue;
    }
    const limit = ENRICH_LIMITS[field];
    if (value.length > limit) {
      extra[field] = value.slice(0, limit).trim();
      issues.push(issue(field, 'VALUE_TOO_LONG', 'WARNING', `Valor muito longo: foi cortado em ${limit} caracteres.`));
    } else extra[field] = value;
  }

  if (enrich && !document && !name && !email) {
    issues.push(issue('document', 'DOCUMENT_MISSING', 'ERROR', 'Informe ao menos CPF, e-mail ou nome para cruzar com a base.'));
  }

  // Autorização
  let authorization: StoredRowData['authorization'] = 'AUTHORIZED';
  if (typeof mapping.authorization === 'number') {
    const rawAuth = cells[mapping.authorization] ?? '';
    const classified = options.authorizationValues?.[normalizeKey(rawAuth)];
    if (classified) authorization = classified;
    else {
      authorization = null;
      issues.push(
        issue('authorization', 'AUTHORIZATION_UNKNOWN', 'ERROR', rawAuth === '' ? 'Situação em branco.' : `Situação "${rawAuth.slice(0, 60)}" não foi classificada como autorizada ou não autorizada.`),
      );
    }
  }

  return { data: { name, document, documentType, email, phone, orderId, externalTicketId, externalQrId, category, authorization, origin, ...extra, authorizationProvided: typeof mapping.authorization === 'number' }, issues };
}


// ── Decisão (compartilhada por análise e processamento) ─────────────────────

export interface ExistingCustomer {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  phoneOriginal?: string | null;
  company?: string | null;
  jobTitle?: string | null;
  revenueRange?: string | null;
  employeeCount?: string | null;
  companyDocument?: string | null;
}

export interface ExistingTicket {
  id: string;
  status: 'PENDING' | 'VALIDATED' | 'REVOKED';
  customerId: string;
  customerDocument: string;
  hasCategory: boolean;
  externalOrderId: string | null;
  externalTicketId: string | null;
  externalQrId: string | null;
  holderName: string | null;
  holderEmail: string | null;
  /** Preenchido quando o ingresso foi bloqueado por uma pessoa (não por importação). */
  revokedById: string | null;
  /** Preenchido quando a revogação veio de uma importação: só nesse caso a importação pode reativar (§8.3). */
  revokedImportId: string | null;
}

export interface Plan {
  analysis: DecidedAnalysis;
  issues: RowIssue[];
  createCustomer: boolean;
  customerFill: { name?: string; email?: string; phone?: string; phoneOriginal?: string } & Partial<Record<EnrichField, string>>;
  createTicket: { status: 'PENDING' | 'REVOKED' } | null;
  revoke: boolean;
  restore: boolean;
  transfer: boolean;
  ticketFill: { category?: string; externalTicketId?: string; externalQrId?: string; externalOrderId?: string; holderName?: string; holderEmail?: string };
}

function emptyPlan(analysis: DecidedAnalysis, issues: RowIssue[]): Plan {
  return {
    analysis,
    issues,
    createCustomer: false,
    customerFill: {},
    createTicket: null,
    revoke: false,
    restore: false,
    transfer: false,
    ticketFill: {},
  };
}

/**
 * Decide o que fazer com uma linha válida diante do estado ATUAL (docs/04 §4.2). Pura: a análise e o processamento
 * chamam a mesma função (o processamento reavalia contra o banco no momento da gravação).
 */
export function decide(input: {
  data: StoredRowData;
  options: ImportOptions;
  customer: ExistingCustomer | null;
  ticket: ExistingTicket | null;
}): Plan {
  const plan = decideCore(input);
  return plan;
}

function decideCore(input: {
  data: StoredRowData;
  options: ImportOptions;
  customer: ExistingCustomer | null;
  ticket: ExistingTicket | null;
}): Plan {
  const { data, options, customer, ticket } = input;
  const issues: RowIssue[] = [];
  const plan = emptyPlan('UNCHANGED', issues);
  if (!data.document || !data.authorization) return emptyPlan('INVALID', issues);

  const fillCustomer = (target: ExistingCustomer | null): void => {
    if (!target) return;
    if (!target.name && data.name) plan.customerFill.name = data.name;
    if (!target.email && data.email) plan.customerFill.email = data.email;
    if (!target.phone && data.phone) {
      plan.customerFill.phone = data.phone;
      if (!target.phoneOriginal) plan.customerFill.phoneOriginal = data.phone;
    }
    for (const field of ENRICH_FIELDS) {
      if (!target[field] && data[field]) plan.customerFill[field] = data[field];
    }
    if (target.name && data.name && normalizeSearchText(target.name) !== normalizeSearchText(data.name)) {
      issues.push(issue('name', 'NAME_DIFFERS', 'WARNING', 'O nome da planilha difere do cadastrado: o cadastrado foi mantido.'));
    }
  };

  if (!ticket) {
    plan.createCustomer = customer === null;
    plan.createTicket = { status: data.authorization === 'REVOKED' ? 'REVOKED' : 'PENDING' };
    plan.analysis = customer ? 'NEW_TICKET' : 'NEW';
    fillCustomer(customer);
    return plan;
  }

  // Ingresso já existente
  if (ticket.customerDocument !== data.document) {
    if (options.allowHolderChange && options.updateExisting && ticket.status === 'PENDING') {
      plan.transfer = true;
      plan.createCustomer = customer === null;
      issues.push(issue('document', 'HOLDER_CHANGED', 'WARNING', 'O ingresso mudou de titular na planilha: foi transferido ao novo CPF/CNPJ.'));
    } else {
      issues.push(issue('externalTicketId', 'EXTERNAL_TICKET_CONFLICT', 'ERROR', 'Este código de ingresso já pertence a outro CPF/CNPJ.'));
      return emptyPlan('INVALID', issues);
    }
  }
  if (!options.updateExisting) return plan;

  fillCustomer(customer);

  // Sem coluna de situação a importação não revoga nem reativa ingressos existentes.
  const statusKnown = data.authorizationProvided !== false;
  if (!statusKnown) {
    /* mantém a situação atual */
  } else if (data.authorization === 'REVOKED') {
    if (ticket.status === 'VALIDATED') {
      issues.push(issue('authorization', 'ALREADY_VALIDATED', 'WARNING', 'A planilha revoga um ingresso que já foi validado: nada foi alterado.'));
    } else if (ticket.status === 'PENDING') {
      plan.revoke = true;
    }
  } else if (ticket.status === 'REVOKED') {
    if (ticket.revokedImportId === null) {
      issues.push(issue('authorization', 'REVOKED_MANUALLY', 'WARNING', 'O ingresso foi bloqueado manualmente: a importação não o reativa.'));
    } else {
      plan.restore = true;
    }
  }
  if (!ticket.hasCategory && data.category) plan.ticketFill.category = data.category;
  if (!ticket.externalTicketId && data.externalTicketId) plan.ticketFill.externalTicketId = data.externalTicketId;
  if (data.externalQrId && data.externalQrId !== ticket.externalQrId) plan.ticketFill.externalQrId = data.externalQrId;
  if (!ticket.externalOrderId && data.orderId) plan.ticketFill.externalOrderId = data.orderId;
  if (data.name && data.name !== ticket.holderName) plan.ticketFill.holderName = data.name;
  if (data.email && data.email !== ticket.holderEmail) plan.ticketFill.holderEmail = data.email;

  const changes =
    plan.revoke ||
    plan.restore ||
    plan.transfer ||
    Object.keys(plan.customerFill).length > 0 ||
    Object.keys(plan.ticketFill).length > 0;
  plan.analysis = changes ? 'UPDATE' : 'UNCHANGED';
  return plan;
}
