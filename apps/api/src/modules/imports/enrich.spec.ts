import { describe, expect, it } from 'vitest';
import { decideEnrich, fullNameKey, matchCustomer, type CustomerIndex, type EnrichCustomer } from './enrich.js';
import type { StoredRowData } from './import-rules.js';

const customer = (over: Partial<EnrichCustomer> = {}): EnrichCustomer => ({
  id: 'c1', document: '52998224725', name: 'Ana Souza', email: 'ana@exemplo.test', phone: null, phoneOriginal: null,
  company: null, jobTitle: null, revenueRange: null, employeeCount: null, companyDocument: null, needsReview: false, ...over,
});
const data = (over: Partial<StoredRowData> = {}): StoredRowData =>
  ({
    name: null, document: null, documentType: null, email: null, phone: null, orderId: null, externalTicketId: null,
    category: null, authorization: 'AUTHORIZED', origin: null, company: null, jobTitle: null, revenueRange: null,
    employeeCount: null, companyDocument: null, ...over,
  });
const options = { mode: 'ENRICH', createMissing: false } as never;
const indexOf = (...list: EnrichCustomer[]): CustomerIndex => {
  const index: CustomerIndex = { byDocument: new Map(), byEmail: new Map(), byName: new Map() };
  for (const c of list) {
    index.byDocument.set(c.document, c);
    if (c.email) index.byEmail.set(c.email, [...(index.byEmail.get(c.email) ?? []), c]);
    const key = fullNameKey(c.name);
    if (key) index.byName.set(key, [...(index.byName.get(key) ?? []), c]);
  }
  return index;
};

describe('cruzamento do modo ENRICH', () => {
  it('prefere CPF, depois e-mail, depois nome', () => {
    const index = indexOf(customer());
    expect(matchCustomer(data({ document: '52998224725', email: 'x@y.test' }), index)?.by).toBe('DOCUMENT');
    expect(matchCustomer(data({ email: 'ana@exemplo.test' }), index)?.by).toBe('EMAIL');
    expect(matchCustomer(data({ document: '11144477735', email: 'ana@exemplo.test' }), index)).toBeNull();
    expect(matchCustomer(data({ name: 'ANA  Sousa' }), index)).toBeNull();
    expect(matchCustomer(data({ name: 'Ána Souza' }), index)?.by).toBe('NAME');
  });
  it('nome sem sobrenome ou ambíguo não cruza', () => {
    expect(matchCustomer(data({ name: 'Ana' }), indexOf(customer()))).toBeNull();
    const dup = indexOf(customer(), customer({ id: 'c2', document: '11144477735', email: 'b@exemplo.test' }));
    expect(matchCustomer(data({ name: 'Ana Souza' }), dup)).toBeNull();
  });
});

describe('decideEnrich', () => {
  it('completa campos novos; repetir o mesmo dado não muda nada', () => {
    const row = data({ document: '52998224725', company: 'Empresa Teste', jobTitle: 'Diretora', phone: '11999990000' });
    const first = decideEnrich({ data: row, options, index: indexOf(customer()) });
    expect(first.analysis).toBe('UPDATE');
    expect(first.set).toMatchObject({ company: 'Empresa Teste', jobTitle: 'Diretora' });
    expect(first.fill).toMatchObject({ phone: '11999990000', phoneOriginal: '11999990000' });
    const again = decideEnrich({ data: row, options, index: indexOf(customer({ company: 'Empresa Teste', jobTitle: 'Diretora', phone: '11999990000', phoneOriginal: '11999990000' })) });
    expect(again.analysis).toBe('UNCHANGED');
  });
  it('cruzado por nome marca revisão (uma vez só)', () => {
    const row = data({ name: 'Ana Souza', company: 'X' });
    const plan = decideEnrich({ data: row, options, index: indexOf(customer()) });
    expect(plan.matchedBy).toBe('NAME');
    expect(plan.markForReview).toBe(true);
    expect(plan.issues.map((i) => i.code)).toContain('MATCHED_BY_NAME');
    expect(decideEnrich({ data: row, options, index: indexOf(customer({ needsReview: true })) }).markForReview).toBe(false);
  });
  it('sem correspondência: NOT_MATCHED; com createMissing e CPF, cria', () => {
    const row = data({ document: '11144477735', name: 'Beto Lima' });
    expect(decideEnrich({ data: row, options, index: indexOf(customer()) }).analysis).toBe('NOT_MATCHED');
    const create = decideEnrich({ data: row, options: { mode: 'ENRICH', createMissing: true } as never, index: indexOf(customer()) });
    expect(create.analysis).toBe('NEW');
    expect(create.create).toBe(true);
  });
});
