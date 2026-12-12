import { describe, expect, it } from 'vitest';
import { profileColumns } from './import-profile.js';

describe('sugestão de colunas da base Eduzz (BRL Experience)', () => {
  const column = (header: string, values: string[] = []) => ({ header, values });

  it('código QR vira o código do ingresso e a fatura vira o pedido, não o faturamento mensal', () => {
    const { suggestedMapping } = profileColumns([
      column('CÓDIGO QR (Nº INGRESSO)', ['2611ABCDEF', '2611ABCDE1']),
      column('UUID', ['a337914e-a1c3-4b89-a90d-37b60ab3f0eb']),
      column('NOME', ['Maria Souza']),
      column('FATURAMENTO MENSAL', ['Até 50 mil']),
      column('FATURA EDUZZ', ['103545648']),
    ]);
    expect(suggestedMapping.externalTicketId).toBe(0);
    expect(suggestedMapping.orderId).toBe(4);
    expect(suggestedMapping.revenueRange).toBe(3);
  });
});
