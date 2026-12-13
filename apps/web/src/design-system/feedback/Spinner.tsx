import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../utils/cn';

const spinnerStyles = cva('inline-block animate-spin-slow rounded-full border-current border-t-transparent', {
  variants: { size: { sm: 'size-4 border', md: 'size-6 border', lg: 'size-10 border-[1.5px]' } },
  defaultVariants: { size: 'md' },
});

export interface SpinnerProps extends VariantProps<typeof spinnerStyles> {
  /** Texto anunciado a leitores de tela (e exibido ao lado quando "showLabel"). */
  label?: string;
  showLabel?: boolean;
  /** Dentro de um controle que já anuncia o estado (ex.: botão com aria-busy). */
  decorative?: boolean;
  className?: string;
}

/** Indicador de carregamento circular. Anuncia "Carregando" via role=status. */
export function Spinner({
  size,
  label = 'Carregando',
  showLabel = false,
  decorative = false,
  className,
}: SpinnerProps) {
  const ring = <span aria-hidden="true" className={cn(spinnerStyles({ size }), className)} />;
  if (decorative) return ring;
  return (
    <span role="status" className="inline-flex items-center gap-2 text-fg">
      {ring}
      {showLabel ? (
        <span className="text-label text-fg-muted">{label}</span>
      ) : (
        <span className="sr-only">{label}</span>
      )}
    </span>
  );
}
