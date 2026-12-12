import { Slot } from 'radix-ui';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { PRESSED } from '../utils/tokens';

export interface FabProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  asChild?: boolean;
}

/** Botão de ação central da navegação inferior: 64px, ouro BRL sólido. */
export const Fab = forwardRef<HTMLButtonElement, FabProps>(function Fab(
  { label, icon, asChild = false, className, type, children, ...rest },
  ref,
) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      ref={ref}
      type={asChild ? undefined : (type ?? 'button')}
      aria-label={label}
      className={cn(
        'group relative inline-flex size-16 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand ' +
          'transition-[transform,filter] duration-(--duration-fast) ease-standard hover:bg-brand-hover ' +
          'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled) [&_svg]:size-7 [&_svg]:stroke-[1.75]',
        PRESSED,
        className,
      )}
      {...rest}
    >
      <span aria-hidden="true" className="contents">
        {icon}
      </span>
      <Slot.Slottable>{children}</Slot.Slottable>
    </Comp>
  );
});
