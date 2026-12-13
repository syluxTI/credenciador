import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { PRESSED } from '../utils/tokens';
import { Spinner } from '../feedback/Spinner';

/*
 * Botão do sistema (DS §06). Tudo é pílula (999px): nenhum canto vivo em elemento interativo.
 * O primário é Paper cheio sobre Ink (e Ink cheio sobre Paper) — a monocromia não admite cor de marca.
 * O "glass" é o vidro-lente de exemplos/button: quinas claras opostas, anel interno e brilho diagonal.
 * Acentos de estado não preenchem botão (DS §02): "danger" e "success" sinalizam na borda e no texto.
 */
const buttonStyles = cva(
  'group/btn relative isolate inline-flex select-none items-center justify-center gap-2 whitespace-nowrap ' +
    'rounded-full lente-hover disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled) ' +
    'aria-busy:cursor-progress hover:not-disabled:-translate-y-0.5',
  {
    variants: {
      variant: {
        primary:
          'bg-(--cta) text-cta-text hover:not-disabled:scale-[1.04] hover:not-disabled:shadow-glow ' +
          'disabled:hover:bg-(--cta)',
        brand:
          'bg-brand text-on-brand hover:not-disabled:scale-[1.04] hover:not-disabled:shadow-glow',
        glass: 'lente refracao text-fg hover:not-disabled:scale-[1.03]',
        secondary:
          'border border-line bg-transparent text-fg-muted hover:not-disabled:scale-[1.03] ' +
          'hover:not-disabled:border-(--fg) hover:not-disabled:text-fg',
        dashed:
          'border border-dashed border-line-strong bg-transparent text-fg-muted ' +
          'hover:not-disabled:border-(--fg) hover:not-disabled:text-fg',
        ghost: 'bg-transparent text-fg-muted hover:not-disabled:bg-brand-soft hover:not-disabled:text-fg',
        danger:
          'border border-(--danger) bg-danger-soft text-danger-text hover:not-disabled:scale-[1.03] ' +
          'hover:not-disabled:shadow-[0_0_34px_color-mix(in_srgb,var(--danger)_28%,transparent)]',
        success:
          'border border-(--success) bg-success-soft text-success-text hover:not-disabled:scale-[1.03] ' +
          'hover:not-disabled:shadow-[0_0_34px_color-mix(in_srgb,var(--success)_28%,transparent)]',
      },
      /* Medidas do DS: 15-17px de texto, 28-32px de respiro lateral, peso 500/600. */
      size: {
        sm: 'h-10 px-5 text-label font-medium pointer-coarse:h-11',
        md: 'h-12 px-7 text-[0.9375rem] font-medium',
        lg: 'h-13 px-8 text-[1rem] font-medium',
        xl: 'h-14 px-9 text-[1.0625rem] font-semibold',
      },
      fullWidth: { true: 'w-full', false: '' },
    },
    defaultVariants: { variant: 'secondary', size: 'md', fullWidth: false },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, Omit<VariantProps<typeof buttonStyles>, 'fullWidth'> {
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  asChild?: boolean;
}

/** Botão do sistema. "primary" é o CTA único da tela; "xl" tem 56px. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant,
    size,
    fullWidth,
    loading = false,
    leftIcon,
    rightIcon,
    asChild = false,
    className,
    children,
    onClick,
    type,
    disabled,
    ...rest
  },
  ref,
) {
  const Comp = asChild ? Slot.Root : 'button';
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <Comp
      ref={ref}
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonStyles({ variant, size, fullWidth }), PRESSED, className)}
      disabled={disabled}
      aria-busy={loading || undefined}
      data-loading={loading || undefined}
      onClick={handleClick}
      {...rest}
    >
      {variant === 'glass' ? (
        <>
          <span aria-hidden="true" className="lente-brilho" />
          <span aria-hidden="true" className="lente-anel" />
        </>
      ) : null}
      {loading ? <Spinner size="sm" decorative /> : leftIcon}
      <Slot.Slottable>{children}</Slot.Slottable>
      {!loading ? rightIcon : null}
    </Comp>
  );
});
