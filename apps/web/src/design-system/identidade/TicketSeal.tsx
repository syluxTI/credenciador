import { TICKET_TIER_LABELS, ticketTierFromCategory, type TicketTier } from '@credenciador/shared';
import type { CSSProperties } from 'react';
import { cn } from '../utils/cn';

/*
 * Faixa do ingresso na monocromia: a hierarquia é a escada de opacidade, não a cor.
 * VIP leva a tinta cheia (invertida), Gold a borda em 100%, Silver a superfície.
 */
const STYLE: Record<TicketTier, CSSProperties> = {
  VIP: { backgroundColor: 'var(--fg)', color: 'var(--canvas)' },
  GOLD: { border: '1px solid var(--fg)', color: 'var(--fg)' },
  SILVER: { backgroundColor: 'var(--surface-muted)', color: 'var(--fg-muted)' },
};
const NEUTRAL: CSSProperties = { backgroundColor: 'var(--surface-muted)', color: 'var(--fg-muted)' };

export interface TicketSealProps {
  /** Faixa já conhecida (VIP, GOLD, SILVER). */
  tier?: TicketTier | null;
  /** Nome da categoria do ingresso: a faixa é derivada por `ticketTierFromCategory` (shared). */
  category?: string | null;
  className?: string;
}

/**
 * Selo de ingresso. Categoria sem faixa reconhecida mostra o próprio nome em selo neutro;
 * sem nada, não renderiza.
 */
export function TicketSeal({ tier, category, className }: TicketSealProps) {
  const resolved = tier ?? ticketTierFromCategory(category);
  const label = resolved ? TICKET_TIER_LABELS[resolved] : (category ?? null);
  if (!label) return null;
  return (
    <span
      data-ticket={resolved ?? 'OTHER'}
      className={cn(
        'eyebrow inline-flex items-center whitespace-nowrap rounded-full px-3 py-1',
        className,
      )}
      style={resolved ? STYLE[resolved] : NEUTRAL}
    >
      {label}
    </span>
  );
}
