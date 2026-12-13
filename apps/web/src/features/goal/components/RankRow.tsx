import type { RankingEntry, RankingSort } from '@credenciador/shared';
import { formatBRL } from '@credenciador/shared';
import { cn } from '@/design-system';
import { entryValue, productsLabel } from '../format';
import { PersonPhoto } from './PersonPhoto';

const MEDAL: Record<number, { bg: string; fg: string }> = {
  1: { bg: 'var(--fg)', fg: 'var(--canvas)' },
  2: { bg: 'var(--t62)', fg: 'var(--canvas)' },
  3: { bg: 'var(--t30)', fg: 'var(--canvas)' },
};

/** Linha do ranking com a foto da pessoa (mesmo desenho do RankingRow do design system). */
export function RankRow({ entry, sort }: { entry: RankingEntry; sort: RankingSort }) {
  const medal = MEDAL[entry.position];
  return (
    <li
      data-highlight={entry.isMe ? 'true' : undefined}
      className={cn(
        'flex items-center gap-3 border-b border-line px-1 py-3',
        entry.isMe && 'rounded-xl border-transparent bg-brand-soft px-3',
      )}
    >
      <span
        data-medal={medal ? String(entry.position) : undefined}
        className="grid size-7 shrink-0 place-items-center rounded-full text-caption font-bold"
        style={medal ? { backgroundColor: medal.bg, color: medal.fg } : { color: 'var(--mu)' }}
      >
        {entry.position}º
      </span>
      <PersonPhoto name={entry.displayName} photoUrl={entry.photoUrl} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body font-bold text-fg">
          {entry.displayName}
          {entry.isMe ? ' (você)' : ''}
        </span>
        <span className="truncate text-caption text-fg-muted">
          {sort === 'VALUE' ? productsLabel(entry.itemCount) : formatBRL(entry.paidCents)}
        </span>
      </span>
      <span className="shrink-0 text-body-lg font-extrabold tabular-nums text-fg">{entryValue(entry, sort)}</span>
    </li>
  );
}
