import { type DateRange, type ReportPeriod, resolvePeriodRange } from '@credenciador/shared';
import type { Event } from '../../generated/prisma/client.js';

/** Contexto de um relatório: evento, fuso, dias e intervalo do período (datas "AAAA-MM-DD" no fuso do evento). */
export interface ReportContext {
  event: Event;
  timezone: string;
  days: string[];
  period: ReportPeriod;
  range: DateRange;
}

const dateOnly = (value: Date): string => value.toISOString().slice(0, 10);

export function buildContext(event: Event, period: ReportPeriod): ReportContext {
  const days = event.days.map(dateOnly);
  const goalEnd = event.goalWindowEnd ? dateOnly(event.goalWindowEnd) : null;
  return { event, timezone: event.timezone, days, period, range: resolvePeriodRange(period, days, goalEnd) };
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();
const hourFormats = new Map<string, Intl.DateTimeFormat>();

/** Data local ("AAAA-MM-DD") de um instante no fuso. */
export function localDate(value: Date, timezone: string): string {
  let format = dateFormats.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
    dateFormats.set(timezone, format);
  }
  return format.format(value);
}

/** Hora local (0 a 23) de um instante no fuso. */
export function localHour(value: Date, timezone: string): number {
  let format = hourFormats.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' });
    hourFormats.set(timezone, format);
  }
  return Number(format.format(value)) % 24;
}

/** `date` ("AAAA-MM-DD") está dentro do intervalo (limites nulos = sem limite)? */
export function inRange(date: string | null, range: DateRange): boolean {
  if (!date) return false;
  if (range.from !== null && date < range.from) return false;
  if (range.to !== null && date > range.to) return false;
  return true;
}

/** Instante dentro do intervalo, pelo dia local. */
export function instantInRange(value: Date | null, ctx: ReportContext): boolean {
  return value ? inRange(localDate(value, ctx.timezone), ctx.range) : false;
}

export function toRange(range: DateRange): { from: string | null; to: string | null } {
  const empty = range.from !== null && range.to !== null && range.from > range.to;
  return empty ? { from: null, to: null } : { from: range.from, to: range.to };
}

/** Horas 0 a 23 com contagem; devolve só as horas com movimento, em ordem. */
export function hourlySeries(hours: number[]): { hour: number; count: number }[] {
  const counts = new Map<number, number>();
  for (const hour of hours) counts.set(hour, (counts.get(hour) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([hour, count]) => ({ hour, count }));
}

export function peakOf(series: { hour: number; count: number }[]): number | null {
  let best: { hour: number; count: number } | null = null;
  for (const point of series) if (!best || point.count > best.count) best = point;
  return best ? best.hour : null;
}

/** Rateio do total do pedido (com desconto e arredondamento) entre os itens, proporcional ao preço de cada um. */
export function allocateTotal(unitPrices: number[], totalCents: number): number[] {
  const subtotal = unitPrices.reduce((sum, value) => sum + value, 0);
  if (unitPrices.length === 0) return [];
  if (subtotal <= 0) return unitPrices.map((_, index) => (index === 0 ? totalCents : 0));
  let used = 0;
  return unitPrices.map((price, index) => {
    if (index === unitPrices.length - 1) return totalCents - used;
    const share = Math.round((price * totalCents) / subtotal);
    used += share;
    return share;
  });
}
