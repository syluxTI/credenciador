import { Check } from 'lucide-react';
import { Checkbox as CheckboxPrimitive } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface CheckboxProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: ReactNode;
  id?: string;
  disabled?: boolean;
  'aria-label'?: string;
  className?: string;
}

/** Caixa de seleção com área de toque de 44px (o rótulo também aciona). */
export function Checkbox({
  checked,
  onCheckedChange,
  label,
  id,
  disabled = false,
  'aria-label': ariaLabel,
  className,
}: CheckboxProps) {
  const generated = useId();
  const controlId = id ?? generated;
  return (
    <div className={cn('flex min-h-11 items-center gap-3', className)}>
      <CheckboxPrimitive.Root
        id={controlId}
        checked={checked}
        disabled={disabled}
        aria-label={label ? undefined : ariaLabel}
        onCheckedChange={(state) => onCheckedChange(state === true)}
        className="grid size-6 shrink-0 place-items-center rounded-xs border-2 border-line-control bg-surface transition-colors duration-(--duration-fast) data-[state=checked]:border-brand data-[state=checked]:bg-brand disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)"
      >
        <CheckboxPrimitive.Indicator>
          <Check aria-hidden="true" className="size-4 stroke-[3] text-on-brand" />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      {label ? (
        <label htmlFor={controlId} className="cursor-pointer py-2 text-body text-fg">
          {label}
        </label>
      ) : null}
    </div>
  );
}
