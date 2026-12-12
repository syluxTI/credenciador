import { Check } from 'lucide-react';
import { cn } from '../utils/cn';

export interface StepperProps {
  steps: string[];
  /** Índice (0-based) da etapa atual. */
  current: number;
}

/** Indicador de etapas de um fluxo (ex.: importação). */
export function Stepper({ steps, current }: StepperProps) {
  return (
    <ol className="flex items-center gap-2" aria-label="Etapas">
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={step}
            aria-current={active ? 'step' : undefined}
            className="flex min-w-0 flex-1 flex-col gap-2"
          >
            <span
              className={cn(
                'h-1.5 rounded-full transition-colors duration-(--duration-base)',
                done || active ? 'bg-brand' : 'bg-line-strong',
              )}
              aria-hidden="true"
            />
            <span
              className={cn(
                'flex items-center gap-1.5 truncate text-caption',
                active ? 'text-brand-text' : done ? 'text-fg' : 'text-fg-subtle',
              )}
            >
              {done ? (
                <Check aria-hidden="true" className="size-3.5 shrink-0 stroke-[3]" />
              ) : (
                <span aria-hidden="true">{index + 1}.</span>
              )}
              <span className="truncate">{step}</span>
              {done ? <span className="sr-only">(concluída)</span> : null}
              {active ? <span className="sr-only">(etapa atual)</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
