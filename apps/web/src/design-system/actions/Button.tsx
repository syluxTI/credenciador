import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { PRESSED } from '../utils/tokens';
import { Spinner } from '../feedback/Spinner';

const buttonStyles = cva(
  'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-bold ' +
    'transition-[transform,background-color,box-shadow,filter] duration-(--duration-fast) ease-standard ' +
    'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled) aria-busy:cursor-progress',
  {
    variants: {
      variant: {
        primary:
          'bg-(--cta) text-cta-text hover:bg-(--cta-hover) disabled:hover:bg-(--cta)',
        brand: 'bg-brand text-on-brand hover:bg-brand-hover',
        secondary: 'border border-line bg-surface text-fg hover:bg-[color-mix(in_srgb,var(--surface),var(--fg)_6%)]',
        dashed: 'border-[1.5px] border-dashed border-(--mu) bg-transparent text-fg hover:bg-[color-mix(in_srgb,transparent,var(--fg)_6%)]',
        ghost: 'bg-transparent text-fg hover:bg-[color-mix(in_srgb,transparent,var(--fg)_7%)]',
        danger: 'bg-vanguard text-white hover:bg-[#7a000b]',
        success: 'bg-green text-shadow hover:bg-[#7aa840]',
      },
      size: {
        sm: 'h-9 px-4 text-label pointer-coarse:h-11',
        md: 'h-11 px-5 text-body',
        lg: 'h-12 px-6 text-body-lg',
        xl: 'h-14 px-8 text-title',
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

/** Botão do sistema. "primary" (ouro BRL, texto #1D1D1B) é o CTA único da tela; "xl" tem 56px. */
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
      {loading ? <Spinner size="sm" decorative /> : leftIcon}
      <Slot.Slottable>{children}</Slot.Slottable>
      {!loading ? rightIcon : null}
    </Comp>
  );
});
