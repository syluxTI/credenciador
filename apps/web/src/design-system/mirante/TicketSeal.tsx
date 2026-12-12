import { TICKET_TIER_LABELS, ticketTierFromCategory, type TicketTier } from '@credenciador/shared';
import type { CSSProperties } from 'react';
import { cn } from '../utils/cn';

const STYLE: Record<TicketTier, CSSProperties> = {
  VIP: { backgroundColor: '#ffcd01', color: '#1d1d1b' },
  GOLD: { backgroundColor: 'var(--was)', color: 'var(--tx)' },
  SILVER: { backgroundColor: 'var(--sf2)', color: 'var(--tx)' },
};
const NEUTRAL: CSSProperties = { backgroundColor: 'var(--sf2)', color: 'var(--tx)' };

export interface TicketSealProps {
  /** Faixa já conhecida (VIP, GOLD, SILVER). */
  tier?: TicketTier | null;
  /** Nome da categoria do ingresso: a faixa é derivada por `ticketTierFromCategory` (shared). */
  category?: string | null;
  className?: string;
}

/**
 * Selo de ingresso: VIP (ouro com texto escuro), Gold (fundo laranja suave), Silver (superfície forte).
 * Categoria sem faixa reconhecida mostra o próprio nome em selo neutro; sem nada, não renderiza.
 */
export function TicketSeal({ tier, category, className }: TicketSealProps) {
  const resolved = tier ?? ticketTierFromCategory(category);
  const label = resolved ? TICKET_TIER_LABELS[resolved] : (category ?? null);
  if (!label) return null;
  return (
    <span
      data-ticket={resolved ?? 'OTHER'}
      className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-caption font-bold', className)}
      style={resolved ? STYLE[resolved] : NEUTRAL}
    >
      {label}
    </span>
  );
}
