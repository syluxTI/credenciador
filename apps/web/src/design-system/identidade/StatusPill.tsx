import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export type StatusPillTone = 'ok' | 'wait' | 'cash' | 'neutral';

/**
 * Pílula de status: fundo em alfa da própria tinta e um ponto de estado pequeno.
 * Só OK e Warn são acentos; "cash" e "neutral" ficam na monocromia (DS §02).
 */
const TONES: Record<StatusPillTone, { bg: string; dot: string }> = {
  ok: { bg: 'var(--oks)', dot: 'var(--ok)' },
  wait: { bg: 'var(--was)', dot: 'var(--wa)' },
  cash: { bg: 'var(--acs)', dot: 'var(--fg)' },
  neutral: { bg: 'var(--surface-muted)', dot: 'var(--fg-subtle)' },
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
      className={cn(
        'inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1 text-caption font-medium text-fg',
        className,
      )}
      style={{ backgroundColor: t.bg }}
    >
      <span aria-hidden="true" data-dot className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: t.dot }} />
      {children}
    </span>
  );
}
