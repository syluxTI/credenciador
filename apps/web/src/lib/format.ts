/** Formatação pt-BR. Datas no fuso do evento (padrão America/Sao_Paulo). */
export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';
const LOCALE = 'pt-BR';

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

export function formatDateTime(value: string | Date | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  if (!value) return EMPTY_VALUE;
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'short', timeStyle: 'short', timeZone }).format(
    toDate(value),
  );
}

export function formatDate(value: string | Date | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  if (!value) return EMPTY_VALUE;
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeZone }).format(toDate(value));
}

export function formatTime(value: string | Date | null | undefined, timeZone = DEFAULT_TIMEZONE): string {
  if (!value) return EMPTY_VALUE;
  return new Intl.DateTimeFormat(LOCALE, { timeStyle: 'short', timeZone }).format(toDate(value));
}

const RELATIVE_STEPS: { unit: Intl.RelativeTimeFormatUnit; seconds: number }[] = [
  { unit: 'day', seconds: 86_400 },
  { unit: 'hour', seconds: 3_600 },
  { unit: 'minute', seconds: 60 },
];

/** "há 3 min", "há 2 horas", "agora há pouco". */
export function formatRelative(value: string | Date | null | undefined, now: Date = new Date()): string {
  if (!value) return EMPTY_VALUE;
  const diffSeconds = Math.round((toDate(value).getTime() - now.getTime()) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 45) return 'agora há pouco';
  const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'always', style: 'short' });
  for (const step of RELATIVE_STEPS) {
    if (abs >= step.seconds) return rtf.format(Math.round(diffSeconds / step.seconds), step.unit);
  }
  return rtf.format(Math.round(diffSeconds / 60), 'minute');
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}

/** `ratio` de 0 a 1 → "42%" (ou "42,5%" com `fractionDigits`). */
export function formatPercent(ratio: number, fractionDigits = 0): string {
  return new Intl.NumberFormat(LOCALE, {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(ratio);
}

/** Segundos → "2 min 05 s" / "45 s". */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${rest} s`;
  return `${minutes} min${rest ? ` ${String(rest).padStart(2, '0')} s` : ''}`;
}

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

/** Dias "AAAA-MM-DD" → "20 e 21 de novembro" (ou "30 de novembro e 1 de dezembro"). Sem dias, texto vazio. */
export function formatEventDays(days: readonly string[]): string {
  const parts = days
    .map((day) => /^(\d{4})-(\d{2})-(\d{2})$/.exec(day))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ month: Number(match[2]) - 1, day: Number(match[3]) }))
    .filter((p) => p.month >= 0 && p.month < 12);
  if (parts.length === 0) return '';
  const last = parts[parts.length - 1]!;
  if (parts.every((p) => p.month === last.month)) {
    const numbers = parts.map((p) => String(p.day));
    const head = numbers.length > 1 ? `${numbers.slice(0, -1).join(', ')} e ${numbers[numbers.length - 1]}` : numbers[0];
    return `${head} de ${MONTHS[last.month]}`;
  }
  const items = parts.map((p) => `${p.day} de ${MONTHS[p.month]}`);
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}` : items[0]!;
}

/** "5561998123344" -> "(61) 99812-3344" */
export function formatWhatsapp(phone: string | null): string {
  if (!phone) return 'Não informado';
  const digits = phone.length > 11 ? phone.slice(-11) : phone;
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone;
}

/** Valor vazio em células de tabela e textos curtos. */
export const EMPTY_VALUE = '-';
/** Valor vazio em fichas e listas de rótulo/valor. */
export const NOT_INFORMED = 'Não informado';
