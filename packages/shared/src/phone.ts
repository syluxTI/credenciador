import { onlyDigits } from './text.js';

/**
 * WhatsApp (equipe e participantes). Formato canônico: só dígitos com DDI 55 → "5561998123344" (12 ou 13 dígitos).
 * Aceita qualquer máscara; 10 ou 11 dígitos recebem o 55 na frente. Devolve null se não for um número brasileiro válido.
 */
export function normalizeWhatsapp(input: string): string | null {
  const digits = onlyDigits(input);
  let full: string;
  if (digits.length === 10 || digits.length === 11) full = `55${digits}`;
  else if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) full = digits;
  else return null;
  const ddd = Number(full.slice(2, 4));
  if (ddd < 11 || ddd > 99) return null;
  // Celular de 9 dígitos começa com 9.
  if (full.length === 13 && full.charAt(4) !== '9') return null;
  return full;
}

/** "5561998123344" → "(61) 99812-3344". */
export function formatWhatsapp(input: string): string {
  const digits = onlyDigits(input);
  const local = digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return input;
}

/**
 * Link de conversa 1:1 do WhatsApp com mensagem pronta (doc 09): https://wa.me/55DDDNUMERO?text=...
 * Devolve null se o número não for válido.
 */
export function buildWhatsappUrl(phone: string, text?: string): string | null {
  const number = normalizeWhatsapp(phone);
  if (!number) return null;
  const query = text && text.length > 0 ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${number}${query}`;
}
