import { normalizeSearchText, type ImportOptions } from '@credenciador/shared';
import { type DbClient } from '../../infra/prisma/prisma.service.js';
import { ENRICH_FIELDS, type DecidedAnalysis, type EnrichField, type RowIssue, type StoredRowData } from './import-rules.js';

/**
 * Modo ENRICH (Typeform): completa participantes existentes. Chave de cruzamento, nesta ordem:
 * CPF → e-mail → nome completo (este marca o participante para revisão). Sem correspondência única, vai para o relatório.
 */
export interface EnrichCustomer {
  id: string;
  document: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  phoneOriginal: string | null;
  company: string | null;
  jobTitle: string | null;
  revenueRange: string | null;
  employeeCount: string | null;
  companyDocument: string | null;
  needsReview: boolean;
}

export type MatchedBy = 'DOCUMENT' | 'EMAIL' | 'NAME';

export interface CustomerIndex {
  byDocument: Map<string, EnrichCustomer>;
  byEmail: Map<string, EnrichCustomer[]>;
  byName: Map<string, EnrichCustomer[]>;
}

const select = {
  id: true,
  document: true,
  name: true,
  email: true,
  phone: true,
  phoneOriginal: true,
  company: true,
  jobTitle: true,
  revenueRange: true,
  employeeCount: true,
  companyDocument: true,
  needsReview: true,
} as const;

const IN_CHUNK = 5000;
const chunk = <T>(items: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += IN_CHUNK) out.push(items.slice(i, i + IN_CHUNK));
  return out;
};

/** Nome completo normalizado (sem acento, minúsculo); só serve de chave com nome e sobrenome. */
export function fullNameKey(name: string | null): string | null {
  if (!name) return null;
  const key = normalizeSearchText(name);
  return key.split(' ').length >= 2 ? key : null;
}

export async function loadCustomerIndex(db: DbClient, rows: readonly StoredRowData[]): Promise<CustomerIndex> {
  const index: CustomerIndex = { byDocument: new Map(), byEmail: new Map(), byName: new Map() };
  const push = (map: Map<string, EnrichCustomer[]>, key: string, customer: EnrichCustomer): void => {
    const list = map.get(key) ?? [];
    if (!list.some((item) => item.id === customer.id)) list.push(customer);
    map.set(key, list);
  };
  const docs = [...new Set(rows.map((r) => r.document).filter((v): v is string => v !== null))];
  const emails = [...new Set(rows.map((r) => r.email).filter((v): v is string => v !== null))];
  const names = [...new Set(rows.map((r) => fullNameKey(r.name)).filter((v): v is string => v !== null))];
  for (const part of chunk(docs)) {
    for (const c of await db.customer.findMany({ where: { document: { in: part } }, select })) index.byDocument.set(c.document, c);
  }
  for (const part of chunk(emails)) {
    for (const c of await db.customer.findMany({ where: { email: { in: part } }, select })) {
      if (c.email) push(index.byEmail, c.email.toLowerCase(), c);
    }
  }
  for (const part of chunk(names)) {
    for (const c of await db.customer.findMany({ where: { nameSearch: { in: part } }, select })) {
      const key = fullNameKey(c.name);
      if (key) push(index.byName, key, c);
    }
  }
  return index;
}

export function matchCustomer(data: StoredRowData, index: CustomerIndex): { customer: EnrichCustomer; by: MatchedBy } | null {
  if (data.document) {
    const hit = index.byDocument.get(data.document);
    if (hit) return { customer: hit, by: 'DOCUMENT' };
    // A linha traz CPF e ele não existe na base: e-mail ou nome poderiam ser de outra pessoa (e-mail compartilhado).
    return null;
  }
  if (data.email) {
    const hits = index.byEmail.get(data.email.toLowerCase());
    if (hits?.length === 1) return { customer: hits[0] as EnrichCustomer, by: 'EMAIL' };
  }
  const nameKey = fullNameKey(data.name);
  if (nameKey) {
    const hits = index.byName.get(nameKey);
    if (hits?.length === 1) return { customer: hits[0] as EnrichCustomer, by: 'NAME' };
  }
  return null;
}

export interface EnrichPlan {
  analysis: DecidedAnalysis;
  issues: RowIssue[];
  matchedBy: MatchedBy | null;
  customer: EnrichCustomer | null;
  /** Campos vazios do cadastro preenchidos com o que veio da planilha. */
  fill: { name?: string; email?: string; phone?: string; phoneOriginal?: string };
  /** Campos complementares gravados (a resposta mais recente vale). */
  set: Partial<Record<EnrichField, string>>;
  markForReview: boolean;
  /** createMissing: participante + ingresso novos. */
  create: boolean;
}

const issue = (field: RowIssue['field'], code: RowIssue['code'], message: string): RowIssue => ({ field, code, severity: 'WARNING', message });

export function decideEnrich(input: { data: StoredRowData; options: ImportOptions; index: CustomerIndex }): EnrichPlan {
  const { data, options, index } = input;
  const issues: RowIssue[] = [];
  const plan: EnrichPlan = { analysis: 'UNCHANGED', issues, matchedBy: null, customer: null, fill: {}, set: {}, markForReview: false, create: false };
  const match = matchCustomer(data, index);

  if (!match) {
    if (options.createMissing && data.document) {
      plan.analysis = 'NEW';
      plan.create = true;
      return plan;
    }
    plan.analysis = 'NOT_MATCHED';
    issues.push(issue(null, 'NOT_MATCHED', options.createMissing ? 'Sem correspondência na base e sem CPF para criar o participante.' : 'Sem correspondência na base (CPF, e-mail ou nome).'));
    return plan;
  }

  const { customer, by } = match;
  plan.customer = customer;
  plan.matchedBy = by;
  if (by === 'EMAIL') {
    issues.push(issue('email', 'MATCHED_BY_EMAIL', 'Cruzado pelo e-mail (o CPF não foi encontrado ou não veio).'));
  }
  if (by === 'NAME') {
    plan.markForReview = !customer.needsReview;
    issues.push(issue('name', 'MATCHED_BY_NAME', 'Cruzado só pelo nome: o participante foi marcado para revisão.'));
  }
  if (by !== 'NAME' && customer.name && data.name && normalizeSearchText(customer.name) !== normalizeSearchText(data.name)) {
    issues.push(issue('name', 'NAME_DIFFERS', 'O nome da planilha difere do cadastrado: o cadastrado foi mantido.'));
  }

  if (!customer.name && data.name) plan.fill.name = data.name;
  if (!customer.email && data.email) plan.fill.email = data.email;
  if (!customer.phone && data.phone) {
    plan.fill.phone = data.phone;
    if (!customer.phoneOriginal) plan.fill.phoneOriginal = data.phone;
  }
  for (const field of ENRICH_FIELDS) {
    const value = data[field];
    if (value && value !== customer[field]) plan.set[field] = value;
  }
  const changes = Object.keys(plan.fill).length > 0 || Object.keys(plan.set).length > 0 || plan.markForReview;
  plan.analysis = changes ? 'UPDATE' : 'UNCHANGED';
  return plan;
}
