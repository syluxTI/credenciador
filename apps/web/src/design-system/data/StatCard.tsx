import type { ReactNode } from 'react';
import { Skeleton } from '../feedback/Skeleton';
import { cn } from '../utils/cn';

type StatTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

const ICON_TONES: Record<StatTone, string> = {
  neutral: 'bg-surface-muted text-fg-muted',
  brand: 'bg-brand-soft text-brand-text',
  success: 'bg-success-soft text-success-text',
  warning: 'bg-warning-soft text-warning-text',
  danger: 'bg-danger-soft text-danger-text',
};

export interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  loading?: boolean;
}

/** Indicador (KPI): rótulo em caixa-alta, número grande tabular, dica e ícone. */
export function StatCard({ label, value, hint, icon, tone = 'neutral', loading = false }: StatCardProps) {
  return (
    <div className="glass flex flex-col gap-2 rounded-xl p-4" aria-busy={loading || undefined}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-overline uppercase text-fg-subtle">{label}</p>
        {icon ? (
          <span
            aria-hidden="true"
            className={cn(
              'grid size-9 shrink-0 place-items-center rounded-full [&_svg]:size-[18px] [&_svg]:stroke-[1.75]',
              ICON_TONES[tone],
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>
      {loading ? (
        <Skeleton className="h-9 w-24" />
      ) : (
        <p className="display text-display tabular-nums text-fg">{value}</p>
      )}
      {hint && !loading ? <p className="text-caption text-fg-muted">{hint}</p> : null}
    </div>
  );
}
