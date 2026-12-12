import { useEffect, useState } from 'react';

/** Valor com atraso (evita uma requisição por tecla na busca). */
export function useDebounced<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

/** Deslocamento (ms) do fuso em relação ao UTC no instante dado. */
function offsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/**
 * Converte "AAAA-MM-DD" (data escolhida no fuso do evento) para ISO UTC: início ou fim do dia.
 * Devolve undefined para valor vazio ou inválido.
 */
export function dayBoundaryIso(day: string, timeZone: string, edge: 'start' | 'end'): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const local = edge === 'start' ? Date.UTC(y, m - 1, d, 0, 0, 0) : Date.UTC(y, m - 1, d, 23, 59, 59, 999);
  const guess = new Date(local);
  const iso = new Date(local - offsetMs(timeZone, guess));
  return Number.isNaN(iso.getTime()) ? undefined : iso.toISOString();
}
