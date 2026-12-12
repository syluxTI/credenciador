import { formatBRL, formatBRLCompact } from '@credenciador/shared';

export const brl = formatBRL;
export const brlShort = formatBRLCompact;

/** Rótulos "8h" a "23h" para as horas com movimento (preenche as lacunas entre a primeira e a última). */
export function hourBarData(series: { hour: number; count: number }[]): { values: number[]; labels: string[]; peakIndex: number | undefined } {
  if (series.length === 0) return { values: [], labels: [], peakIndex: undefined };
  const first = Math.min(...series.map((p) => p.hour));
  const last = Math.max(...series.map((p) => p.hour));
  const byHour = new Map(series.map((p) => [p.hour, p.count]));
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const values = hours.map((h) => byHour.get(h) ?? 0);
  const max = Math.max(...values);
  return { values, labels: hours.map((h) => `${h}h`), peakIndex: max > 0 ? values.indexOf(max) : undefined };
}

export function peakText(peakHour: number | null): string {
  return peakHour === null ? 'Sem check-ins no período.' : `Pico entre ${peakHour}h e ${peakHour + 1}h.`;
}
