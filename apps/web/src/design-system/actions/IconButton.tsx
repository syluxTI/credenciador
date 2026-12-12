import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { PRESSED } from '../utils/tokens';

const iconButtonStyles = cva(
  'inline-flex shrink-0 items-center justify-center rounded-full text-fg transition-[transform,background-color,box-shadow] ' +
    'duration-(--duration-fast) ease-standard disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled) [&_svg]:size-5 [&_svg]:stroke-[1.75]',
  {
    variants: {
      variant: {
        glass: 'border border-line bg-surface hover:bg-surface-muted',
        ghost: 'bg-transparent hover:bg-[color-mix(in_srgb,transparent,var(--fg)_7%)]',
        secondary:
          'border border-line bg-surface-muted hover:bg-[color-mix(in_srgb,var(--surface-muted),var(--fg)_6%)]',
      },
      size: { sm: 'size-9 pointer-coarse:size-11', md: 'size-11', lg: 'size-12' },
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

/** Botão circular só com ícone (44px), no estilo "controle flutuante" do iOS. */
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
