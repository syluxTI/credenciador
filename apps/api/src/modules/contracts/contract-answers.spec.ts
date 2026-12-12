import { describe, expect, it } from 'vitest';
import { readContractAnswers } from './contract-answers.js';

describe('leitura das respostas do formulário de contrato', () => {
  it('formato atual (B2B): empresa, endereço, quem assina e sócio', () => {
    const read = readContractAnswers({
      company: {
        document: '11222333000181',
        legalName: 'Empresa Teste Ltda',
        address: { zipCode: '01001000', street: 'Rua A', number: '10', complement: null, district: 'Centro', city: 'São Paulo', state: 'SP' },
      },
      representative: { fullName: 'Ana Souza', document: '52998224725', jobTitle: 'Sócia', email: 'ana@exemplo.com', phone: '11999990000' },
      includesPartner: true,
      partner: { fullName: 'Beto Lima', document: null, jobTitle: 'Diretor', email: 'beto@exemplo.com', phone: '11988880000' },
      acceptsTerms: true,
    });
    expect(read).toMatchObject({ legalName: 'Empresa Teste Ltda', companyDocument: '11222333000181', city: 'São Paulo', state: 'SP' });
    expect(read.representative).toMatchObject({ fullName: 'Ana Souza', document: '52998224725', jobTitle: 'Sócia' });
    expect(read.partner).toMatchObject({ fullName: 'Beto Lima', document: null });
  });

  it('formato antigo (antes do B2B): endereço e contato soltos na raiz viram endereço e quem assina', () => {
    const read = readContractAnswers({
      fullName: 'Carlos Dias',
      email: 'carlos@exemplo.com',
      phone: '11977770000',
      zipCode: '01001000',
      street: 'Rua B',
      number: '20',
      district: 'Centro',
      city: 'Campinas',
      state: 'SP',
      billingTo: 'PF',
      acceptsTerms: true,
    });
    expect(read).toMatchObject({ legalName: '', companyDocument: '', street: 'Rua B', city: 'Campinas', zipCode: '01001000' });
    expect(read.representative).toMatchObject({ fullName: 'Carlos Dias', email: 'carlos@exemplo.com', document: null, jobTitle: '' });
    expect(read.partner).toBeNull();
  });

  it('resposta vazia ou inválida não quebra', () => {
    expect(readContractAnswers(null)).toMatchObject({ legalName: '', representative: { fullName: '' }, partner: null });
    expect(readContractAnswers('texto')).toMatchObject({ legalName: '' });
  });
});
