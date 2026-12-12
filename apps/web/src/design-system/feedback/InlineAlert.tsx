import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const TONES: Record<AlertTone, { box: string; icon: LucideIcon }> = {
  info: { box: 'bg-info-soft text-info-text', icon: Info },
  success: { box: 'bg-success-soft text-success-text', icon: CircleCheck },
  warning: { box: 'bg-warning-soft text-warning-text', icon: TriangleAlert },
  danger: { box: 'bg-danger-soft text-danger-text', icon: CircleAlert },
};

export interface InlineAlertProps {
  tone: AlertTone;
  title?: string;
  children?: ReactNode;
  className?: string;
}

/** Aviso embutido na página. Erros e avisos usam role=alert; informação, role=status. */
export function InlineAlert({ tone, title, children, className }: InlineAlertProps) {
  const { box, icon: Icon } = TONES[tone];
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-lg p-4 text-body', box, className)}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 stroke-[1.75]" />
      <div className="min-w-0 flex-1">
        {title ? <p className="text-title">{title}</p> : null}
        {children ? <div className={cn(title && 'mt-0.5', 'text-body')}>{children}</div> : null}
      </div>
    </div>
  );
}
