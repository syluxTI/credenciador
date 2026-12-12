/** Fusos IANA mais comuns no Brasil (o nome é o que o administrador vê). */
export const BRAZIL_TIME_ZONES = [
  { value: 'America/Sao_Paulo', label: 'Brasília (São Paulo, Rio, Belo Horizonte)' },
  { value: 'America/Manaus', label: 'Manaus (Amazonas)' },
  { value: 'America/Cuiaba', label: 'Cuiabá (Mato Grosso)' },
  { value: 'America/Campo_Grande', label: 'Campo Grande (Mato Grosso do Sul)' },
  { value: 'America/Belem', label: 'Belém (Pará)' },
  { value: 'America/Fortaleza', label: 'Fortaleza (Ceará)' },
  { value: 'America/Recife', label: 'Recife (Pernambuco)' },
  { value: 'America/Bahia', label: 'Salvador (Bahia)' },
  { value: 'America/Porto_Velho', label: 'Porto Velho (Rondônia)' },
  { value: 'America/Rio_Branco', label: 'Rio Branco (Acre)' },
  { value: 'America/Noronha', label: 'Fernando de Noronha' },
] as const;

interface Parts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function partsIn(date: Date, timeZone: string): Parts {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const get = (type: string) => Number(f.formatToParts(date).find((p) => p.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

/** ISO (UTC) → valor de `<input type="datetime-local">` no fuso do evento ("2026-12-05T09:00"). */
export function isoToZonedInput(iso: string | null, timeZone: string): string {
  if (!iso) return '';
  const p = partsIn(new Date(iso), timeZone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Valor de `datetime-local` interpretado no fuso do evento → ISO (UTC). Vazio → null. */
export function zonedInputToIso(value: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [number, number, number, number, number];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Descobre o deslocamento do fuso naquele instante (duas passadas cobrem a virada de horário de verão).
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = partsIn(new Date(guess), timeZone);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    guess += wall - shown;
  }
  return new Date(guess).toISOString();
}
