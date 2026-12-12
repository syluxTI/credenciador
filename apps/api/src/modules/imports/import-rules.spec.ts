import { describe, expect, it } from 'vitest';
import { decide, normalizeRow, type ExistingTicket, type StoredRowData } from './import-rules.js';

const data = (over: Partial<StoredRowData> = {}): StoredRowData =>
  ({
    name: 'Ana', document: '52998224725', documentType: 'CPF', email: 'ana@exemplo.test', phone: null,
    orderId: null, externalTicketId: 'T1', category: null, authorization: 'AUTHORIZED', authorizationProvided: true, origin: null, company: null, jobTitle: null, revenueRange: null, employeeCount: null, companyDocument: null,
    ...over,
  });
const options = { mode: 'TICKETS', defaultOrigin: 'SALE', createMissing: false, source: 'SPREADSHEET', updateExisting: true, allowHolderChange: false, headerRow: 1 } as never;
const ticket = (over: Partial<ExistingTicket> = {}): ExistingTicket => ({
  id: 't', status: 'REVOKED', customerId: 'c', customerDocument: '52998224725', hasCategory: true,
  externalOrderId: null, externalTicketId: 'T1', externalQrId: null, holderName: null, holderEmail: null, revokedById: null, revokedImportId: null, ...over,
});
const customer = { id: 'c', name: 'Ana', email: 'ana@exemplo.test', phone: null };

describe('decide: reativação de ingresso revogado (§8.3)', () => {
  it('restaura somente quando a revogação veio de importação', () => {
    const plan = decide({ data: data(), options, customer, ticket: ticket({ revokedImportId: 'imp-1' }) });
    expect(plan.restore).toBe(true);
  });
  it('não restaura sem revokedImportId, mesmo sem revokedById', () => {
    const plan = decide({ data: data(), options, customer, ticket: ticket() });
    expect(plan.restore).toBe(false);
    expect(plan.issues.map((i) => i.code)).toContain('REVOKED_MANUALLY');
  });
});

describe('normalizeRow: relatório de inconsistências', () => {
  const mapping = { name: 0, document: 1, category: 2, origin: 3, company: 4, companyDocument: 5 } as never;
  const codes = (cells: string[], opts: unknown = options) => normalizeRow(cells, mapping, opts as never).issues.map((i) => i.code);
  it('nome sem sobrenome e sem tipo de ingresso viram avisos', () => {
    expect(codes(['Ana', '52998224725', '', '', '', ''])).toEqual(expect.arrayContaining(['NAME_WITHOUT_SURNAME', 'CATEGORY_MISSING']));
    expect(codes(['Ana Souza', '52998224725', 'VIP', '', '', ''])).not.toContain('NAME_WITHOUT_SURNAME');
  });
  it('classifica a origem: cortesia/convite = COURTESY; o resto, a origem padrão', () => {
    const origin = (value: string) => normalizeRow(['Ana Souza', '52998224725', 'VIP', value, '', ''], mapping, options).data.origin;
    expect(origin('Cortesia')).toBe('COURTESY');
    expect(origin('Venda')).toBe('SALE');
    expect(origin('')).toBe('SALE');
  });
  it('empresa e CNPJ da empresa; CNPJ inválido vira aviso', () => {
    const ok = normalizeRow(['Ana Souza', '52998224725', 'VIP', '', 'Empresa Teste', '11.222.333/0001-81'], mapping, options);
    expect(ok.data.company).toBe('Empresa Teste');
    expect(ok.data.companyDocument).toBe('11222333000181');
    expect(codes(['Ana Souza', '52998224725', 'VIP', '', '', '123'])).toContain('COMPANY_DOCUMENT_INVALID');
  });
  it('ENRICH: documento é opcional, mas precisa de CPF, e-mail ou nome', () => {
    const enrich = { ...(options as object), mode: 'ENRICH' } as never;
    expect(codes(['Ana Souza', '', '', '', '', ''], enrich)).not.toContain('DOCUMENT_MISSING');
    expect(codes(['', '', '', '', '', ''], enrich)).toContain('DOCUMENT_MISSING');
    expect(codes(['Ana Souza', '123', '', '', '', ''], enrich)).toContain('DOCUMENT_INVALID');
  });
});

describe('normalizeRow: telefone', () => {
  it('telefone com 0 de tronco é gravado normalizado; inválido vira aviso', () => {
    const mapping = { name: 0, document: 1, phone: 2 } as never;
    const ok = normalizeRow(['Ana', '52998224725', '011 98765-4321'], mapping, options);
    expect(ok.data.phone).toBe('11987654321');
    const bad = normalizeRow(['Ana', '52998224725', '12345'], mapping, options);
    expect(bad.data.phone).toBeNull();
    expect(bad.issues.map((i) => i.code)).toContain('PHONE_INVALID');
  });
});
