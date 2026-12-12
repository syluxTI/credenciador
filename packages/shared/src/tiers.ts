import type { TicketTier } from './enums.js';
import { normalizeKey } from './text.js';

/**
 * Faixa visual do selo de ingresso a partir do nome da categoria importada ("Ingresso VIP 2026" → VIP).
 * VIP: fundo ouro · GOLD: fundo laranja suave · SILVER: superfície forte. Sem correspondência → null (selo neutro).
 */
export function ticketTierFromCategory(categoryName: string | null | undefined): TicketTier | null {
  if (!categoryName) return null;
  const words = normalizeKey(categoryName).split(' ');
  if (words.includes('vip')) return 'VIP';
  if (words.includes('gold') || words.includes('ouro')) return 'GOLD';
  if (words.includes('silver') || words.includes('prata')) return 'SILVER';
  return null;
}
