import { z } from 'zod';
import type { DocumentType } from './enums.js';

/**
 * CPF e CNPJ: normalização, validação de dígitos verificadores, formatação e máscara.
 *
 * Forma normalizada (a única gravada no banco):
 *   CPF  → 11 dígitos
 *   CNPJ → 12 caracteres [0-9A-Z] + 2 dígitos verificadores
 * O CNPJ alfanumérico (Receita Federal, em vigor desde julho/2026) usa o mesmo módulo 11,
 * tomando o valor de cada caractere como (código ASCII − 48): '0'..'9' → 0..9, 'A' → 17 … 'Z' → 42.
 */

const CNPJ_WEIGHTS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const CNPJ_WEIGHTS_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

/** Remove máscara, espaços e pontuação; mantém dígitos e letras (em maiúsculas). */
export function normalizeDocument(input: string): string {
  return input.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/** Deduz o tipo pelo formato normalizado (não confere dígitos verificadores). */
export function detectDocumentType(input: string): DocumentType | null {
  const doc = normalizeDocument(input);
  if (/^\d{11}$/.test(doc)) return 'CPF';
  if (/^[0-9A-Z]{12}\d{2}$/.test(doc)) return 'CNPJ';
  return null;
}

export function isValidCpf(input: string): boolean {
  const cpf = normalizeDocument(input);
  if (!/^\d{11}$/.test(cpf)) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;
  const checkDigit = (length: number): number => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(cpf[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return checkDigit(9) === Number(cpf[9]) && checkDigit(10) === Number(cpf[10]);
}

export function isValidCnpj(input: string): boolean {
  const cnpj = normalizeDocument(input);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj)) return false;
  if (/^(.)\1{13}$/.test(cnpj)) return false;
  const checkDigit = (weights: readonly number[]): number => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) {
      sum += (cnpj.charCodeAt(i) - 48) * (weights[i] as number);
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return checkDigit(CNPJ_WEIGHTS_1) === Number(cnpj[12]) && checkDigit(CNPJ_WEIGHTS_2) === Number(cnpj[13]);
}

export function isValidDocument(input: string): boolean {
  const type = detectDocumentType(input);
  if (type === 'CPF') return isValidCpf(input);
  if (type === 'CNPJ') return isValidCnpj(input);
  return false;
}

export interface ParsedDocument {
  /** Forma normalizada. */
  document: string;
  type: DocumentType;
}

/** Normaliza e valida; devolve null quando não é um CPF/CNPJ válido. */
export function parseDocument(input: string): ParsedDocument | null {
  const document = normalizeDocument(input);
  const type = detectDocumentType(document);
  if (!type) return null;
  const valid = type === 'CPF' ? isValidCpf(document) : isValidCnpj(document);
  return valid ? { document, type } : null;
}

/** 12345678909 → 123.456.789-09 · 12345678000195 → 12.345.678/0001-95. Entrada inválida é devolvida como veio. */
export function formatDocument(input: string): string {
  const doc = normalizeDocument(input);
  if (doc.length === 11) return `${doc.slice(0, 3)}.${doc.slice(3, 6)}.${doc.slice(6, 9)}-${doc.slice(9)}`;
  if (doc.length === 14) {
    return `${doc.slice(0, 2)}.${doc.slice(2, 5)}.${doc.slice(5, 8)}/${doc.slice(8, 12)}-${doc.slice(12)}`;
  }
  return input;
}

/**
 * Máscara de exibição: CPF → ***.456.789-** · CNPJ → **.345.678/0001-**.
 * Qualquer outra coisa vira apenas asteriscos (nunca vaza o valor original).
 */
export function maskDocument(input: string): string {
  const doc = normalizeDocument(input);
  if (doc.length === 11) return `***.${doc.slice(3, 6)}.${doc.slice(6, 9)}-**`;
  if (doc.length === 14) return `**.${doc.slice(2, 5)}.${doc.slice(5, 8)}/${doc.slice(8, 12)}-**`;
  return '*'.repeat(Math.min(Math.max(doc.length, 4), 14));
}

/**
 * Aplica a máscara de digitação progressivamente (para campos de formulário).
 * Até 11 caracteres numéricos formata como CPF; acima disso, como CNPJ.
 */
export function formatDocumentPartial(input: string): string {
  const doc = normalizeDocument(input).slice(0, 14);
  const asCpf = doc.length <= 11 && /^\d*$/.test(doc);
  if (asCpf) {
    return doc
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
  }
  return doc
    .replace(/^(.{2})(.)/, '$1.$2')
    .replace(/^(.{2})\.(.{3})(.)/, '$1.$2.$3')
    .replace(/^(.{2})\.(.{3})\.(.{3})(.)/, '$1.$2.$3/$4')
    .replace(/^(.{2})\.(.{3})\.(.{3})\/(.{4})(.)/, '$1.$2.$3/$4-$5');
}

export interface RecoveredDocument extends ParsedDocument {
  /** true quando foi preciso recompor zeros à esquerda. */
  recovered: boolean;
}

/**
 * Como parseDocument, mas recupera documentos que perderam zeros à esquerda — caso típico de
 * planilhas que guardam CPF/CNPJ como número (ex.: 1234567890 → 01234567890).
 *
 * Regras conservadoras (cerca de 1% dos números aleatórios "viram" documento válido ao completar zeros,
 * então só se completa o que é plausível):
 *   - apenas valores puramente numéricos;
 *   - 8 a 10 dígitos  → tenta CPF  (até 3 zeros perdidos);
 *   - 11 a 13 dígitos → tenta CNPJ (até 3 zeros perdidos);
 *   - o resultado precisa ter dígitos verificadores válidos.
 */
export function recoverDocument(input: string): RecoveredDocument | null {
  const direct = parseDocument(input);
  if (direct) return { ...direct, recovered: false };
  const normalized = normalizeDocument(input);
  if (!/^\d+$/.test(normalized)) return null;
  if (normalized.length >= 8 && normalized.length <= 10) {
    const cpf = parseDocument(normalized.padStart(11, '0'));
    return cpf ? { ...cpf, recovered: true } : null;
  }
  if (normalized.length >= 11 && normalized.length <= 13) {
    const cnpj = parseDocument(normalized.padStart(14, '0'));
    return cnpj ? { ...cnpj, recovered: true } : null;
  }
  return null;
}

/** Campo de CPF/CNPJ: aceita com ou sem máscara e entrega a forma normalizada. */
export const documentSchema = z
  .string({ error: 'Informe o CPF ou CNPJ' })
  .trim()
  .min(1, 'Informe o CPF ou CNPJ')
  .max(32, 'CPF ou CNPJ inválido')
  .transform((value) => normalizeDocument(value))
  .refine((value) => isValidDocument(value), { error: 'CPF ou CNPJ inválido' });

export type SearchTermKind = 'document' | 'code' | 'name' | 'none';

export interface ClassifiedSearchTerm {
  kind: SearchTermKind;
  /** Documento completo e VÁLIDO, normalizado (somente quando kind = 'document'). */
  document?: string;
  /** Texto para igualdade exata com código de ingresso de origem ou nº do pedido/fatura. */
  code?: string;
  /** Texto normalizado para busca por nome "contém" (normalizeSearchText). */
  name?: string;
}

/**
 * Classifica o termo de busca da porta (docs/04 §8): nunca há busca por PREFIXO de documento
 * (impede reconstruir CPFs/CNPJs completos a partir da máscara).
 *  - CPF/CNPJ completo e válido (com ou sem máscara, inclusive alfanumérico) → document (igualdade exata);
 *  - sem espaços e com algum dígito (ex.: "2605PTVIPJ", "123456") → code (código de ingresso/pedido, exato)
 *    e, se tiver ao menos 3 letras, também name;
 *  - texto com ao menos 3 letras → name;
 *  - o resto (ex.: "123.4") → none (a interface pede o documento completo).
 */
export function classifySearchTerm(input: string): ClassifiedSearchTerm {
  const raw = input.trim();
  const parsed = parseDocument(raw);
  if (parsed) return { kind: 'document', document: parsed.document };
  const letters = (raw.match(/\p{L}/gu) ?? []).length;
  const hasDigit = /\d/.test(raw);
  const nameNorm = raw
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (hasDigit && !/\s/.test(raw) && raw.length >= 3) {
    return letters >= 3 ? { kind: 'code', code: raw, name: nameNorm } : { kind: 'code', code: raw };
  }
  if (letters >= 3) return { kind: 'name', name: nameNorm };
  return { kind: 'none' };
}
