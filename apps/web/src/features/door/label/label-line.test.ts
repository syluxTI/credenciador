import { describe, expect, it } from 'vitest';
import { labelLine } from './label-line';

describe('labelLine', () => {
  it('junta tipo e área, sem repetir e sem vazios', () => {
    expect(labelLine({ tier: 'VIP', category: 'VIP', area: 'Imprensa' })).toBe('VIP · Imprensa');
    expect(labelLine({ tier: null, category: null, area: 'Staff' })).toBe('Staff');
    expect(labelLine({ tier: 'GOLD', category: 'Gold', area: null })).toBe('GOLD');
    expect(labelLine({ tier: null, category: 'Imprensa', area: 'imprensa' })).toBe('Imprensa');
    expect(labelLine({ tier: null, category: null, area: '  ' })).toBe('');
  });
});
