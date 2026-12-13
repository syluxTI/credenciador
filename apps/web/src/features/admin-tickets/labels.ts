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

export const FILTRO_TODOS = 'all';

export const SOURCE_OPTIONS = [
  { value: FILTRO_TODOS, label: 'Todas as origens' },
  { value: 'SPREADSHEET', label: 'Planilha' },
  { value: 'EDUZZ', label: 'Eduzz' },
];

export const DIGITAL_OPTIONS = [
  { value: FILTRO_TODOS, label: 'Digital: todos' },
  { value: 'true', label: 'Com ingresso digital' },
  { value: 'false', label: 'Sem ingresso digital' },
];

export const TICKET_STATUS_OPTIONS = [
  { value: FILTRO_TODOS, label: 'Todas as situações' },
  { value: 'PENDING', label: 'Aguardando credenciamento' },
  { value: 'VALIDATED', label: 'Credenciado' },
  { value: 'REVOKED', label: 'Sem autorização' },
];
