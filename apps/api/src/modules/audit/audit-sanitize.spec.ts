import { describe, expect, it } from 'vitest';
import { sanitizeMetadata, sanitizeMetadataObject } from './audit-sanitize.js';

describe('sanitizeMetadata', () => {
  it('remove chaves sensíveis em qualquer nível', () => {
    const result = sanitizeMetadataObject({
      password: 'x',
      newPassword: 'x',
      passwordHash: 'x',
      token: 'x',
      resetToken: 'x',
      secret: 'x',
      apiSecret: 'x',
      code: '123456',
      shortCode: 'ABCDE-12345',
      otp: '1',
      cookie: 'x',
      authorization: 'x',
      qrPayload: 'CRD1:X',
      csrfToken: 'x',
      keep: 'sim',
      nested: { password: 'x', deep: { token: 'x', ok: 1 } },
    });
    expect(result).toEqual({ keep: 'sim', nested: { deep: { ok: 1 } } });
  });

  it('mascara documentos (por chave e por valor)', () => {
    expect(
      sanitizeMetadataObject({ document: '52998224725', cpf: '529.982.247-25', cnpj: '11.222.333/0001-81' }),
    ).toEqual({
      documentMasked: '**.222.333/0001-**',
    });
    expect(sanitizeMetadata('529.982.247-25')).toBe('***.982.247-**');
    expect(sanitizeMetadata('11222333000181')).toBe(
      '11222333000181'.length === 14 ? '**.222.333/0001-**' : '',
    );
    expect(sanitizeMetadata('texto qualquer')).toBe('texto qualquer');
  });

  it('trunca textos longos, limita profundidade e tipos estranhos', () => {
    expect((sanitizeMetadata('x'.repeat(1000)) as string).length).toBeLessThanOrEqual(501);
    expect(sanitizeMetadata({ a: { b: { c: { d: { e: 1 } } } } })).toEqual({
      a: { b: { c: { d: '[omitido]' } } },
    });
    expect(sanitizeMetadata(new Date('2026-11-16T00:00:00Z'))).toBe('2026-11-16T00:00:00.000Z');
    expect(sanitizeMetadataObject(undefined)).toEqual({});
    expect(sanitizeMetadata(undefined)).toBeNull();
    expect(sanitizeMetadata(10n)).toBe('10');
  });
});
