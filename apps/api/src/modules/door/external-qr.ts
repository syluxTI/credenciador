/**
 * Leitura tolerante de QR externo (Eduzz): o formato do QR não é público, então o texto lido gera uma lista
 * ORDENADA de candidatos a código de ingresso (inviteKey). Cada candidato é comparado de forma EXATA com os
 * códigos importados do evento — nunca há busca parcial. O conteúdo lido jamais é registrado em log.
 */

/** Texto maior que isto não é um código de ingresso (evita trabalho com conteúdo arbitrário). */
export const MAX_QR_TEXT = 2048;
/** Quantidade máxima de candidatos avaliados por leitura. */
export const MAX_QR_CANDIDATES = 20;
/** Tamanho máximo de um código (mesmo limite da coluna external_ticket_id). */
const MAX_CODE_LENGTH = 200;

const URL_PARAMS = new Set(['invitekey', 'invite_key', 'invite', 'code', 'codigo', 'ticket', 'ingresso', 'key']);
const JSON_FIELDS = new Set(['invitekey', 'invite_key', 'code', 'ticket']);
const SPLIT_RE = /[|:;,]/;
const TOKEN_RES = [
  /(?<![A-Za-z0-9])\d{4}[A-Za-z]{6}(?![A-Za-z0-9])/g,
  /(?<![A-Za-z0-9])\d{4}[A-Za-z0-9]{6}(?![A-Za-z0-9])/g,
  /(?<![A-Za-z0-9])\d{6,9}(?![A-Za-z0-9])/g,
  /(?<![0-9A-Fa-f-])[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}(?![0-9A-Fa-f-])/g,
];

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function fromUrl(text: string): string[] {
  if (!/^https?:\/\//i.test(text)) return [];
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const [name, value] of url.searchParams) if (URL_PARAMS.has(name.toLowerCase())) out.push(value);
  const segments = url.pathname.split('/').map((s) => safeDecode(s)).filter((s) => s !== '');
  out.push(...segments.reverse());
  return out;
}

function fromJson(text: string): string[] {
  if (text[0] !== '{' && text[0] !== '[') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const out: string[] = [];
  const walk = (node: unknown, depth: number): void => {
    if (depth > 3 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 10)) walk(item, depth + 1);
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (JSON_FIELDS.has(key.toLowerCase()) && (typeof value === 'string' || typeof value === 'number')) out.push(String(value));
      else walk(value, depth + 1);
    }
  };
  walk(parsed, 0);
  return out;
}

/** Candidatos a código de ingresso, na ordem de tentativa (sem repetição, no máximo MAX_QR_CANDIDATES). */
export function extractQrCandidates(raw: string): string[] {
  const text = raw.trim();
  if (text === '' || text.length > MAX_QR_TEXT) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (value: string): void => {
    const candidate = value.trim();
    if (candidate === '' || candidate.length > MAX_CODE_LENGTH || out.length >= MAX_QR_CANDIDATES || seen.has(candidate)) return;
    seen.add(candidate);
    out.push(candidate);
  };
  add(text);
  fromUrl(text).forEach(add);
  fromJson(text).forEach(add);
  text.split(SPLIT_RE).forEach(add);
  for (const re of TOKEN_RES) for (const match of text.matchAll(re)) add(match[0]);
  return out;
}

/** Formas comparadas de um candidato: ele mesmo e, quando tem letras, a versão em maiúsculas (códigos da Eduzz são maiúsculos). */
export function candidateVariants(candidate: string): string[] {
  return [...new Set([candidate, candidate.toUpperCase(), candidate.toLowerCase()])];
}
