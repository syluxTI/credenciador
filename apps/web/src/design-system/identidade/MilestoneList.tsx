import { cn } from '../utils/cn';
import { IconCheck } from './icons';
import type { EnergyMilestone } from './EnergyBar';

export interface MilestoneListProps {
  milestones: EnergyMilestone[];
  className?: string;
}

/** Lista de marcos da meta: atingidos com a tinta cheia, pendentes com círculo de 1px. */
export function MilestoneList({ milestones, className }: MilestoneListProps) {
  return (
    <ul className={cn('flex flex-col', className)}>
      {milestones.map((m) => (
        <li
          key={`${m.value}-${m.label}`}
          data-reached={m.reached ? 'true' : 'false'}
          className="flex items-center gap-3 border-b border-line py-4"
        >
          <span
            aria-hidden="true"
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-full',
              m.reached ? 'bg-(--fg) text-(--canvas)' : 'border border-line text-transparent',
            )}
          >
            <IconCheck size={15} strokeWidth={1.5} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-body font-medium text-fg">{m.label}</span>
            <span className="text-caption text-fg-muted font-tabular">{m.valueLabel ?? String(m.value)}</span>
          </span>
          <span className="sr-only">{m.reached ? 'Atingido' : 'Pendente'}</span>
        </li>
      ))}
    </ul>
  );
}
