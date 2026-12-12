/**
 * Formato do QR Code NATIVO da plataforma e do código curto digitável.
 *
 *   QR:      "CRD1:" + 32 caracteres Base32 Crockford (160 bits de entropia)
 *   Código:  10 caracteres Base32 Crockford (50 bits), exibido como XXXXX-XXXXX
 *
 * O conteúdo usa apenas dígitos, maiúsculas e ":" → o QR é codificado em modo alfanumérico
 * (símbolo menor, módulos maiores). Nenhum dado pessoal, nada derivável de CPF/CNPJ.
 * A derivação criptográfica do token fica só na API; aqui vivem apenas formato e normalização.
 */

export const QR_PREFIX = 'CRD1:';
export const QR_TOKEN_LENGTH = 32;
export const SHORT_CODE_LENGTH = 10;

/** Alfabeto Base32 de Crockford (sem I, L, O, U). */
export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const TOKEN_REGEX = /^[0-9A-HJKMNP-TV-Z]{32}$/;
const SHORT_CODE_REGEX = /^[0-9A-HJKMNP-TV-Z]{10}$/;

/** Tamanho máximo aceito para qualquer conteúdo lido de um QR (nativo ou externo). */
export const QR_PAYLOAD_MAX_LENGTH = 512;

/**
 * Codifica os primeiros `length * 5` bits de `bytes` em Base32 Crockford.
 * Lança erro se não houver bytes suficientes.
 */
export function encodeCrockford(bytes: Uint8Array, length: number): string {
  if (bytes.length * 8 < length * 5) {
    throw new RangeError(`encodeCrockford: ${length} caracteres exigem ${Math.ceil((length * 5) / 8)} bytes`);
  }
  let out = '';
  let buffer = 0;
  let bits = 0;
  let index = 0;
  while (out.length < length) {
    if (bits < 5) {
      buffer = (buffer << 8) | (bytes[index++] as number);
      bits += 8;
    }
    bits -= 5;
    out += CROCKFORD_ALPHABET[(buffer >> bits) & 31];
    buffer &= (1 << bits) - 1;
  }
  return out;
}

/** Monta o conteúdo do QR nativo a partir do token. */
export function buildQrPayload(token: string): string {
  if (!TOKEN_REGEX.test(token)) throw new Error('Token de QR em formato inválido');
  return QR_PREFIX + token;
}

/**
 * Se `payload` for um QR nativo bem formado, devolve o token (32 caracteres, maiúsculas);
 * caso contrário devolve null. Não diz nada sobre a VALIDADE do ingresso — isso é só no backend.
 */
export function parseNativeQr(payload: string): string | null {
  const text = payload.trim().toUpperCase();
  if (!text.startsWith(QR_PREFIX)) return null;
  const token = text.slice(QR_PREFIX.length);
  return TOKEN_REGEX.test(token) ? token : null;
}

/** true quando o conteúdo tem "cara" de QR nativo (prefixo), mesmo que malformado. */
export function looksLikeNativeQr(payload: string): boolean {
  return payload.trim().toUpperCase().startsWith(QR_PREFIX);
}

/**
 * Normaliza um código curto digitado: maiúsculas, sem espaços/hífens, e as trocas
 * tolerantes de Crockford (O→0, I→1, L→1).
 */
export function normalizeShortCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s\-_.]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

/** Devolve o código normalizado se for bem formado; senão null. */
export function parseShortCode(input: string): string | null {
  const code = normalizeShortCode(input);
  return SHORT_CODE_REGEX.test(code) ? code : null;
}

/** ABCDE12345 → ABCDE-12345. */
export function formatShortCode(code: string): string {
  const normalized = normalizeShortCode(code);
  return `${normalized.slice(0, 5)}-${normalized.slice(5)}`;
}

/** Máscara de digitação progressiva do código curto (para o campo "inserir código"). */
export function formatShortCodePartial(input: string): string {
  const code = normalizeShortCode(input).slice(0, SHORT_CODE_LENGTH);
  return code.length > 5 ? `${code.slice(0, 5)}-${code.slice(5)}` : code;
}
