import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { PRESSED } from '../utils/tokens';

/*
 * Ação circular do DS §06: 30-34px, borda 1px na cor de linha, ícone 11-13px em stroke 1.5.
 * No hover o fundo preenche e o ícone gira 90°. Os tamanhos maiores atendem ao alvo de toque.
 */
const iconButtonStyles = cva(
  'group/ib inline-flex shrink-0 items-center justify-center rounded-full ' +
    'transition-[transform,background-color,color,border-color,box-shadow] duration-(--duration-slow) ease-standard ' +
    'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled) [&_svg]:stroke-[1.5]',
  {
    variants: {
      variant: {
        glass:
          'lente text-fg-muted hover:not-disabled:rotate-90 hover:not-disabled:bg-(--fg) hover:not-disabled:text-(--canvas)',
        ghost:
          'border border-transparent bg-transparent text-fg-muted hover:not-disabled:border-line hover:not-disabled:bg-brand-soft hover:not-disabled:text-fg',
        secondary:
          'border border-line bg-transparent text-fg-muted hover:not-disabled:rotate-90 hover:not-disabled:border-(--fg) hover:not-disabled:bg-(--fg) hover:not-disabled:text-(--canvas)',
      },
      size: {
        sm: 'size-8 [&_svg]:size-3 pointer-coarse:size-11',
        md: 'size-11 [&_svg]:size-4',
        lg: 'size-12 [&_svg]:size-5',
      },
    },
    defaultVariants: { variant: 'glass', size: 'md' },
  },
);

export interface IconButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof iconButtonStyles> {
  /** Nome acessível (obrigatório: o botão não tem texto visível). */
  label: string;
  icon: ReactNode;
}

/** Botão circular só com ícone. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant, size, className, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cn(iconButtonStyles({ variant, size }), PRESSED, className)}
      {...rest}
    >
      <span aria-hidden="true" className="contents">
        {icon}
      </span>
    </button>
  );
});
