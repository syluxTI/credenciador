/**
 * Telefone para comparação (importação): só dígitos, sem zero de tronco/operadora à esquerda e sem DDI 55;
 * 10 ou 11 dígitos, senão null.
 */
export function normalizePhone(value: string): string | null {
  let digits = value.replace(/\D/g, '').replace(/^0+/, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) digits = digits.slice(2);
  return digits.length === 10 || digits.length === 11 ? digits : null;
}
