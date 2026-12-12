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

const MEDAL: Record<number, { bg: string; fg: string }> = {
  1: { bg: '#ffcd01', fg: '#1d1d1b' },
  2: { bg: '#c9c9c9', fg: '#1d1d1b' },
  3: { bg: '#ef8219', fg: '#1d1d1b' },
};

/** Linha do ranking: medalha (1º ouro, 2º prata, 3º laranja; demais só número), avatar, nome, detalhe e valor. */
export function RankingRow({ position, name, detail, value, highlight = false, className }: RankingRowProps) {
  const medal = MEDAL[position];
  return (
    <div
      data-highlight={highlight ? 'true' : undefined}
      className={cn(
        'flex items-center gap-3 border-b border-line px-1 py-3',
        highlight && 'rounded-xl border-transparent bg-brand-soft px-3',
        className,
      )}
    >
      <span
        data-medal={medal ? String(position) : undefined}
        className="grid size-7 shrink-0 place-items-center rounded-full text-caption font-bold"
        style={medal ? { backgroundColor: medal.bg, color: medal.fg } : { color: 'var(--mu)' }}
      >
        {position}º
      </span>
      <Avatar name={name} size="md" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body font-bold text-fg">{name}</span>
        {detail ? <span className="truncate text-caption text-fg-muted">{detail}</span> : null}
      </span>
      <span className="shrink-0 text-body-lg font-extrabold tabular-nums text-fg">{value}</span>
    </div>
  );
}
