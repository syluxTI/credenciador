import { cn } from '../utils/cn';
import { IconCheck } from './icons';
import type { EnergyMilestone } from './EnergyBar';

export interface MilestoneListProps {
  milestones: EnergyMilestone[];
  className?: string;
}

/** Lista de marcos da meta: atingidos com check ouro, pendentes com círculo vazio. Linhas finas, sem cartão. */
export function MilestoneList({ milestones, className }: MilestoneListProps) {
  return (
    <ul className={cn('flex flex-col', className)}>
      {milestones.map((m) => (
        <li
          key={`${m.value}-${m.label}`}
          data-reached={m.reached ? 'true' : 'false'}
          className="flex items-center gap-3 border-b border-line py-3"
        >
          <span
            aria-hidden="true"
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-full',
              m.reached ? 'bg-[#ffcd01] text-[#1d1d1b]' : 'border border-line bg-surface-muted text-transparent',
            )}
          >
            <IconCheck size={16} strokeWidth={2.4} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-body font-semibold text-fg">{m.label}</span>
            <span className="text-caption text-fg-muted">{m.valueLabel ?? String(m.value)}</span>
          </span>
          <span className="sr-only">{m.reached ? 'Atingido' : 'Pendente'}</span>
        </li>
      ))}
    </ul>
  );
}
