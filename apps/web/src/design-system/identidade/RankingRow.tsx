import type { ReactNode } from 'react';
import { Avatar } from '../data/Avatar';
import { cn } from '../utils/cn';

export interface RankingRowProps {
  position: number;
  name: string;
  detail?: ReactNode;
  value: ReactNode;
  /** Linha do próprio usuário: fundo suave de destaque. */
  highlight?: boolean;
  className?: string;
}

/*
 * Pódio na escada de opacidade: 1º leva a tinta cheia, 2º a 62%, 3º a 30%.
 * Monocromia (DS §01) — nenhuma medalha colorida.
 */
const MEDAL: Record<number, { bg: string; fg: string }> = {
  1: { bg: 'var(--fg)', fg: 'var(--canvas)' },
  2: { bg: 'var(--t62)', fg: 'var(--canvas)' },
  3: { bg: 'var(--t30)', fg: 'var(--canvas)' },
};

/** Linha do ranking: posição, avatar, nome, detalhe e valor. */
export function RankingRow({ position, name, detail, value, highlight = false, className }: RankingRowProps) {
  const medal = MEDAL[position];
  return (
    <div
      data-highlight={highlight ? 'true' : undefined}
      className={cn(
        'flex items-center gap-3 border-b border-line px-1 py-4',
        highlight && 'rounded-xl border-transparent bg-brand-soft px-3',
        className,
      )}
    >
      <span
        data-medal={medal ? String(position) : undefined}
        className="grid size-7 shrink-0 place-items-center rounded-full text-caption font-semibold font-tabular"
        style={medal ? { backgroundColor: medal.bg, color: medal.fg } : { color: 'var(--fg-subtle)' }}
      >
        {position}º
      </span>
      <Avatar name={name} size="md" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body font-medium text-fg">{name}</span>
        {detail ? <span className="truncate text-caption text-fg-muted">{detail}</span> : null}
      </span>
      <span className="shrink-0 text-body-lg font-semibold font-tabular text-fg">{value}</span>
    </div>
  );
}
