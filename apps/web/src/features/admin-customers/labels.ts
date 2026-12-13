import type { TicketSource } from '@credenciador/shared';

export const SOURCE_LABELS: Record<TicketSource, string> = {
  SPREADSHEET: 'Planilha',
  EDUZZ: 'Eduzz',
  TYPEFORM: 'Typeform',
  MANUAL: 'Incluído no credenciamento',
};

export const ORIGIN_LABELS = { SALE: 'Venda', COURTESY: 'Cortesia' } as const;

/** "2026-11-20" → "20/11" (dia do evento, sem passar por fuso). */
export const formatDay = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export const REVIEW_OPTIONS = [
  { value: 'all', label: 'Todos os cadastros' },
  { value: 'true', label: 'Para revisar' },
  { value: 'false', label: 'Sem pendência' },
];
