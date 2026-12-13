import { Switch as SwitchPrimitive } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: ReactNode;
  id?: string;
  disabled?: boolean;
  'aria-label'?: string;
  className?: string;
}

/** Interruptor (role=switch). O rótulo também aciona. */
export function Switch({
  checked,
  onCheckedChange,
  label,
  id,
  disabled = false,
  'aria-label': ariaLabel,
  className,
}: SwitchProps) {
  const generated = useId();
  const controlId = id ?? generated;
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-3', className)}>
      {label ? (
        <label htmlFor={controlId} className="cursor-pointer py-2 text-body text-fg">
          {label}
        </label>
      ) : null}
      <SwitchPrimitive.Root
        id={controlId}
        checked={checked}
        disabled={disabled}
        aria-label={label ? undefined : ariaLabel}
        onCheckedChange={onCheckedChange}
        className="relative h-8 w-14 shrink-0 rounded-full bg-line-control transition-colors duration-(--duration-base) ease-standard data-[state=checked]:bg-brand disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)"
      >
        <SwitchPrimitive.Thumb className="block size-6 translate-x-1 rounded-full bg-(--canvas) shadow-sm transition-transform duration-(--duration-base) ease-standard data-[state=checked]:translate-x-7" />
      </SwitchPrimitive.Root>
    </div>
  );
}
