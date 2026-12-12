import type { ReportPeriod } from './enums.js';

/**
 * Períodos dos relatórios e das abas (Dia 20 / Dia 21 / Pós-evento / Consolidado). Datas "AAAA-MM-DD" no fuso do evento.
 * Regra de data (F19): a venda conta no dia do FECHAMENTO (closed_at); o recebimento, no dia do PAGAMENTO (paid_at);
 * check-in, no event_day.
 */
export interface DateRange {
  /** Inclusivo, "AAAA-MM-DD"; null = sem limite. */
  from: string | null;
  /** Inclusivo, "AAAA-MM-DD"; null = sem limite. */
  to: string | null;
}

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * DAY1/DAY2 = eventDays[0]/[1] · POST = dia seguinte ao último dia até goalWindowEnd · ALL = sem limite.
 * Dia inexistente devolve um intervalo vazio impossível (from > to) para a consulta não trazer nada.
 */
export function resolvePeriodRange(
  period: ReportPeriod,
  eventDays: readonly string[],
  goalWindowEnd: string | null,
): DateRange {
  const empty: DateRange = { from: '9999-12-31', to: '0001-01-01' };
  switch (period) {
    case 'DAY1':
      return eventDays[0] ? { from: eventDays[0], to: eventDays[0] } : empty;
    case 'DAY2':
      return eventDays[1] ? { from: eventDays[1], to: eventDays[1] } : empty;
    case 'POST': {
      const last = eventDays[eventDays.length - 1];
      if (!last) return empty;
      return { from: addDays(last, 1), to: goalWindowEnd };
    }
    case 'ALL':
      return { from: null, to: null };
  }
}

const WEEKDAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' });

/** "2026-11-20" → "20/11". */
export function formatDayMonth(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/** "2026-11-20" → "sexta, 20/11". */
export function formatWeekdayDayMonth(date: string): string {
  const weekday = WEEKDAY.format(new Date(`${date}T12:00:00Z`)).replace('-feira', '');
  return `${weekday}, ${formatDayMonth(date)}`;
}

/** Rótulo das abas: DAY1 → "Dia 20", POST → "Pós-evento", ALL → "Consolidado" (fallback "Dia 1"/"Dia 2"). */
export function periodLabel(period: ReportPeriod, eventDays: readonly string[]): string {
  switch (period) {
    case 'DAY1':
      return eventDays[0] ? `Dia ${eventDays[0].slice(8, 10).replace(/^0/, '')}` : 'Dia 1';
    case 'DAY2':
      return eventDays[1] ? `Dia ${eventDays[1].slice(8, 10).replace(/^0/, '')}` : 'Dia 2';
    case 'POST':
      return 'Pós-evento';
    case 'ALL':
      return 'Consolidado';
  }
}

/** Data de hoje ("AAAA-MM-DD") no fuso informado. */
export function todayInTimezone(timezone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Índice do dia do evento (0 = Dia 1) ou null se a data não é dia de evento. */
export function eventDayIndex(date: string, eventDays: readonly string[]): number | null {
  const index = eventDays.indexOf(date);
  return index === -1 ? null : index;
}
