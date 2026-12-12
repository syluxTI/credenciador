import type { OrderDetail } from '@credenciador/shared';
import { IconCheck, cn } from '@/design-system';
import { buildTimeline } from '../order-math';

export function OrderTimeline({ order }: { order: OrderDetail }) {
  const steps = buildTimeline(order);
  const currentIndex = steps.findIndex((step) => !step.done);
  return (
    <ol className="flex flex-col rounded-xl border border-line bg-surface p-4" aria-label="Andamento do pedido">
      {steps.map((step, index) => {
        const current = index === currentIndex && order.status !== 'CANCELED';
        const last = index === steps.length - 1;
        return (
          <li key={step.key} className="flex gap-3.5" aria-current={current ? 'step' : undefined}>
            <div className="flex flex-col items-center">
              <span
                className={cn('grid size-[26px] shrink-0 place-items-center rounded-full', !step.done && 'border-2')}
                style={
                  step.done
                    ? { backgroundColor: 'var(--ok)', color: 'var(--text-on-brand)' }
                    : { borderColor: current ? 'var(--color-orange)' : 'var(--ln)' }
                }
              >
                {step.done ? <IconCheck size={14} strokeWidth={3} /> : null}
              </span>
              {last ? null : (
                <span className="h-6 w-0.5" style={{ backgroundColor: step.done ? 'var(--ok)' : 'var(--ln)' }} />
              )}
            </div>
            <div className="flex min-w-0 flex-col pb-1.5">
              <span className={cn('text-body font-semibold', !step.done && !current && 'text-fg-muted')}>
                {step.title}
                <span className="sr-only">{step.done ? ' (concluído)' : ''}</span>
              </span>
              <span className="text-caption text-fg-muted">{step.detail}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
