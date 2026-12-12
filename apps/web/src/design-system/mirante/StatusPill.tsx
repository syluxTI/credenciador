import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export type StatusPillTone = 'ok' | 'wait' | 'cash' | 'neutral';

/** Pílula com ponto colorido (doc 06): Livre/Pago verde, Fechado/Aguardando laranja, Pago no caixa ouro. */
const TONES: Record<StatusPillTone, { bg: string; dot: string }> = {
  ok: { bg: 'var(--oks)', dot: '#8bbf4a' },
  wait: { bg: 'var(--was)', dot: '#ef8219' },
  cash: { bg: 'var(--acs)', dot: '#ffcd01' },
  neutral: { bg: 'var(--sf2)', dot: 'var(--mu)' },
};

export interface StatusPillProps {
  tone?: StatusPillTone;
  children: ReactNode;
  className?: string;
}

export function StatusPill({ tone = 'neutral', children, className }: StatusPillProps) {
  const t = TONES[tone];
  return (
    <span
      data-tone={tone}
      className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-caption font-semibold text-fg', className)}
      style={{ backgroundColor: t.bg }}
    >
      <span aria-hidden="true" data-dot className="size-2 shrink-0 rounded-full" style={{ backgroundColor: t.dot }} />
      {children}
    </span>
  );
}
