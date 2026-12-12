import { createCustomerRequestSchema } from '@credenciador/shared';
import { describe, expect, it } from 'vitest';
import { compactAddress, providedFields } from './customers.service.js';

describe('createCustomerRequestSchema', () => {
  it('exige só nome e CPF/CNPJ; o restante é opcional e vazio vira null', () => {
    const parsed = createCustomerRequestSchema.parse({
      name: 'Maria Souza',
      document: '529.982.247-25',
      phone: '',
      company: '',
      companyDocument: '',
      address: { zipCode: '', city: '' },
    });
    expect(parsed).toMatchObject({
      name: 'Maria Souza',
      document: '52998224725',
      phone: null,
      company: null,
      companyDocument: null,
      checkIn: true,
      address: { zipCode: null, city: null },
    });
  });

  it('aceita CNPJ como documento principal e normaliza CNPJ da empresa, CEP e UF', () => {
    const parsed = createCustomerRequestSchema.parse({
      name: 'Souza Engenharia',
      document: '11.222.333/0001-81',
      companyDocument: '11.222.333/0001-81',
      tier: 'GOLD',
      checkIn: false,
      address: { zipCode: '01310-100', state: 'sp' },
    });
    expect(parsed.document).toBe('11222333000181');
    expect(parsed.companyDocument).toBe('11222333000181');
    expect(parsed.address).toMatchObject({ zipCode: '01310100', state: 'SP' });
    expect(parsed.checkIn).toBe(false);
  });

  it('recusa nome curto, documento inválido, CNPJ da empresa inválido e UF desconhecida', () => {
    const result = createCustomerRequestSchema.safeParse({
      name: 'M',
      document: '123',
      companyDocument: '11.222.333/0001-00',
      address: { state: 'XX' },
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
    expect(paths).toEqual(expect.arrayContaining(['name', 'document', 'companyDocument', 'address.state']));
  });
});

describe('compactAddress', () => {
  it('guarda só as chaves preenchidas e devolve null quando não há nada', () => {
    expect(compactAddress(null)).toBeNull();
    expect(compactAddress({ zipCode: null, city: null })).toBeNull();
    expect(compactAddress({ zipCode: '01310100', street: null, city: 'São Paulo' })).toEqual({
      zipCode: '01310100',
      city: 'São Paulo',
    });
  });
});

describe('providedFields', () => {
  it('lista os nomes dos campos informados, nunca os valores', () => {
    const fields = providedFields(
      createCustomerRequestSchema.parse({
        name: 'Maria Souza',
        document: '52998224725',
        phone: '11988887777',
        jobTitle: 'Diretora',
        address: { city: 'São Paulo' },
      }),
    );
    expect(fields).toEqual(['name', 'document', 'phone', 'jobTitle', 'address']);
    expect(fields.join(' ')).not.toContain('Maria');
  });
});
