export const IMPORT_STEPS = ['Arquivo', 'Colunas', 'Revisão', 'Concluir'];

/** Etapa do assistente conforme a situação da importação. */
export function stepForStatus(status: string | null, adjusting: boolean): number {
  if (status === null) return 0;
  if (status === 'UPLOADED' || (status === 'VALIDATED' && adjusting)) return 1;
  if (status === 'VALIDATED') return 2;
  return 3;
}

