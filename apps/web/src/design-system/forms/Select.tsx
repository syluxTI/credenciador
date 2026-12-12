import { Check, ChevronDown } from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import { useFieldControl } from './field-context';
import { cn } from '../utils/cn';
import { FILLED_CONTROL } from '../utils/tokens';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  value?: string | undefined;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

/** Lista suspensa acessível (Radix Select) no estilo "filled". */
export function Select({
  value,
  onValueChange,
  options,
  placeholder = 'Selecione',
  disabled = false,
  className,
  'aria-label': ariaLabel,
}: SelectProps) {
  const field = useFieldControl();
  return (
    <SelectPrimitive.Root
      {...(value !== undefined ? { value } : {})}
      onValueChange={onValueChange}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        {...field}
        aria-label={ariaLabel}
        className={cn(
          FILLED_CONTROL,
          'flex h-12 items-center justify-between gap-2 text-left data-[placeholder]:text-fg-subtle',
          className,
        )}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon>
          <ChevronDown aria-hidden="true" className="size-5 stroke-[1.75] text-fg-muted" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={6}
          className="glass-float z-(--z-modal) max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-(--radix-select-trigger-width) overflow-hidden rounded-lg p-1.5 data-[state=open]:animate-pop-in"
        >
          <SelectPrimitive.Viewport>
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                className="relative flex min-h-11 cursor-pointer select-none items-center rounded-sm py-2 pl-3 pr-9 text-body text-fg outline-none data-[disabled]:opacity-(--opacity-disabled) data-[highlighted]:bg-brand-soft data-[highlighted]:text-brand-text"
              >
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-3">
                  <Check aria-hidden="true" className="size-4" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
