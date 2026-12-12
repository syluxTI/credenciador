import { isValidCnpj, isValidCpf } from '@credenciador/shared';
import { describe, expect, it } from 'vitest';
import { generateCnpj, generateCpf, seededRandom } from './document-generator.js';

describe('document-generator', () => {
  it('gera CPFs e CNPJs válidos (numéricos e alfanuméricos)', () => {
    for (let i = 0; i < 300; i++) {
      expect(isValidCpf(generateCpf())).toBe(true);
      expect(isValidCnpj(generateCnpj())).toBe(true);
      const alpha = generateCnpj({ alphanumeric: true });
      expect(isValidCnpj(alpha)).toBe(true);
      expect(alpha).toMatch(/^[0-9A-Z]{12}\d{2}$/);
      expect(alpha).toMatch(/[A-Z]/);
    }
  });

  it('PRNG com seed é determinístico', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    expect(Array.from({ length: 5 }, a)).toEqual(Array.from({ length: 5 }, b));
    expect(generateCpf(seededRandom(7))).toBe(generateCpf(seededRandom(7)));
  });
});
