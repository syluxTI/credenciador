import { describe, expect, it } from 'vitest';
import { formatEventDays } from './format';

describe('formatEventDays', () => {
  it('junta os dias do mesmo mês', () => {
    expect(formatEventDays(['2026-11-20', '2026-11-21'])).toBe('20 e 21 de novembro');
    expect(formatEventDays(['2026-11-20'])).toBe('20 de novembro');
    expect(formatEventDays(['2026-11-19', '2026-11-20', '2026-11-21'])).toBe('19, 20 e 21 de novembro');
  });
  it('meses diferentes e entradas inválidas', () => {
    expect(formatEventDays(['2026-11-30', '2026-12-01'])).toBe('30 de novembro e 1 de dezembro');
    expect(formatEventDays([])).toBe('');
    expect(formatEventDays(['lixo'])).toBe('');
  });
});
