import { cn } from '../utils/cn';

export interface HourBarsProps {
  /** Um valor por hora, na ordem de `labels`. */
  values: number[];
  labels: string[];
  /** Índice da hora atual: barra em tinta cheia, pulsando, e rótulo em destaque. */
  currentIndex?: number;
  /** Altura máxima da barra em px. */
  height?: number;
  'aria-label'?: string;
  className?: string;
}

/** Gráfico por hora: barras na escada de opacidade; a hora atual recebe a tinta cheia e pulsa. */
export function HourBars({
  values,
  labels,
  currentIndex,
  height = 120,
  'aria-label': ariaLabel = 'Vendas por hora',
  className,
}: HourBarsProps) {
  const max = Math.max(1, ...values);
  return (
    <div role="img" aria-label={ariaLabel} className={cn('flex items-end gap-2', className)}>
      {values.map((value, i) => {
        const current = i === currentIndex;
        return (
          <div key={labels[i] ?? i} className="flex min-w-0 flex-1 flex-col items-center gap-2">
            <span
              data-bar={current ? 'atual' : 'normal'}
              className={cn('w-full rounded-[7px]', current && 'animate-carga')}
              style={{
                height: Math.max(4, Math.round((value / max) * height)),
                backgroundColor: current ? 'var(--fg)' : 'var(--t13)',
              }}
            />
            <span
              data-label={current ? 'atual' : undefined}
              className={cn('text-caption font-tabular', current ? 'font-medium text-fg' : 'text-fg-muted')}
            >
              {labels[i]}
            </span>
          </div>
        );
      })}
    </div>
  );
}
