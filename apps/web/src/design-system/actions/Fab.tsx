import { Slot } from 'radix-ui';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { PRESSED } from '../utils/tokens';

export interface FabProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  asChild?: boolean;
}

/**
 * Botão de ação central da navegação inferior. DS §06: círculo de 48-56px com sombra
 * 0 16px 40px a 30-60%; no hover cresce para 1.08 e o ícone gira 45°.
 */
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
        'group/fab relative inline-flex size-14 shrink-0 items-center justify-center rounded-full ' +
          'bg-brand text-on-brand shadow-[0_16px_40px_color-mix(in_srgb,#000_45%,transparent)] ' +
          'transition-[transform,box-shadow] duration-(--duration-slow) ease-standard ' +
          'hover:not-disabled:scale-[1.08] hover:not-disabled:shadow-glow ' +
          'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled) ' +
          '[&_svg]:size-6 [&_svg]:stroke-[1.5] [&_svg]:transition-transform [&_svg]:duration-(--duration-slow) ' +
          '[&_svg]:ease-standard hover:not-disabled:[&_svg]:rotate-45',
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
