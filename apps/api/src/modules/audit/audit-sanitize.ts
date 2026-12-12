import { maskDocument } from '@credenciador/shared';

/**
 * Saneamento do `metadata` da auditoria: NUNCA grava segredo, senha, token, código, conteúdo de QR nem documento
 * completo. Documentos viram a forma mascarada; chaves sensíveis são descartadas; textos longos são truncados.
 */
const SENSITIVE_KEY = /pass(word|wd)|secret|token|authorization|cookie|payload|otp|hash|csrf|qr/i;
const SENSITIVE_EXACT = new Set(['code', 'shortcode', 'short_code', 'verificationcode']);
const CPF_PATTERN = /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/;
const CNPJ_PATTERN = /^[0-9A-Z]{2}\.?[0-9A-Z]{3}\.?[0-9A-Z]{3}\/?[0-9A-Z]{4}-?\d{2}$/;

const MAX_DEPTH = 4;
const MAX_STRING = 500;
const MAX_KEYS = 50;

export function sanitizeMetadata(input: unknown, depth = 0): unknown {
  if (input === null || input === undefined) return null;
  if (typeof input === 'string') return sanitizeString(input);
  if (typeof input === 'number' || typeof input === 'boolean') return input;
  if (input instanceof Date) return input.toISOString();
  if (depth >= MAX_DEPTH) return '[omitido]';
  if (Array.isArray(input)) return input.slice(0, MAX_KEYS).map((item) => sanitizeMetadata(item, depth + 1));
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>).slice(0, MAX_KEYS)) {
      const lowered = key.toLowerCase();
      if (SENSITIVE_KEY.test(key) || SENSITIVE_EXACT.has(lowered)) continue;
      if (lowered === 'document' || lowered === 'cpf' || lowered === 'cnpj') {
        if (typeof value === 'string') out['documentMasked'] = maskDocument(value);
        continue;
      }
      out[key] = sanitizeMetadata(value, depth + 1);
    }
    return out;
  }
  return typeof input === 'bigint' ? input.toString() : '[omitido]';
}

function sanitizeString(value: string): string {
  const trimmed = value.trim();
  if (CPF_PATTERN.test(trimmed) || CNPJ_PATTERN.test(trimmed.toUpperCase())) return maskDocument(trimmed);
  return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
}

export function sanitizeMetadataObject(input: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!input) return {};
  const result = sanitizeMetadata(input);
  return result && typeof result === 'object' && !Array.isArray(result)
    ? (result as Record<string, unknown>)
    : {};
}
