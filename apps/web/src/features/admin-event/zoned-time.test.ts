import { describe, expect, it } from 'vitest';
import { isoToZonedInput, zonedInputToIso } from './zoned-time';

describe('fuso do evento', () => {
  it('converte ida e volta em São Paulo (UTC-3)', () => {
    expect(zonedInputToIso('2026-12-05T09:00', 'America/Sao_Paulo')).toBe('2026-12-05T12:00:00.000Z');
    expect(isoToZonedInput('2026-12-05T12:00:00.000Z', 'America/Sao_Paulo')).toBe('2026-12-05T09:00');
  });
  it('respeita outro fuso (Manaus, UTC-4) e valores vazios', () => {
    expect(zonedInputToIso('2026-12-05T09:00', 'America/Manaus')).toBe('2026-12-05T13:00:00.000Z');
    expect(zonedInputToIso('', 'America/Manaus')).toBeNull();
    expect(isoToZonedInput(null, 'America/Manaus')).toBe('');
  });
});
