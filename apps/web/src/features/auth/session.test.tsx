import { describe, expect, it } from 'vitest';
import { minutesUntilExpiry, SESSION_EXPIRY_WARNING_MINUTES } from './session';

describe('aviso de expiração da sessão', () => {
  const now = new Date('2026-11-16T12:00:00.000Z');

  it('conta minutos inteiros até expiresAt e nunca fica negativo', () => {
    expect(minutesUntilExpiry('2026-11-16T13:30:30.000Z', now)).toBe(90);
    expect(minutesUntilExpiry(new Date('2026-11-16T12:59:59.000Z'), now)).toBe(59);
    expect(minutesUntilExpiry('2026-11-16T11:00:00.000Z', now)).toBe(0);
  });

  it('o aviso da porta começa com menos de 60 minutos', () => {
    expect(SESSION_EXPIRY_WARNING_MINUTES).toBe(60);
    expect(minutesUntilExpiry('2026-11-16T12:59:00.000Z', now) < SESSION_EXPIRY_WARNING_MINUTES).toBe(true);
    expect(minutesUntilExpiry('2026-11-16T13:00:00.000Z', now) < SESSION_EXPIRY_WARNING_MINUTES).toBe(false);
  });
});
