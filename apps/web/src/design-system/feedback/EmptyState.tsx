import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Estado vazio: sempre explica o porquê e oferece a próxima ação. */
export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center gap-3 px-6 py-12 text-center', className)}>
      {icon ? (
        <div
          aria-hidden="true"
          className="grid size-14 place-items-center rounded-2xl bg-brand-soft text-brand-text [&_svg]:size-7 [&_svg]:stroke-[1.75]"
        >
          {icon}
        </div>
      ) : null}
      <h3 className="text-h3 text-fg">{title}</h3>
      {description ? <p className="max-w-sm text-body text-fg-muted">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
