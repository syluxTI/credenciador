import { formatBRL, parseBRLToCents } from '@credenciador/shared';

export { formatBRL, parseBRLToCents };

/** Valor digitado para o campo (centavos → "42000,50"). */
export function centsToInput(cents: number): string {
  const reais = cents / 100;
  return Number.isInteger(reais) ? String(reais) : reais.toFixed(2).replace('.', ',');
}
