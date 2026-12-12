import { ToggleGroup } from 'radix-ui';
import { cn } from '../utils/cn';

export interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  'aria-label'?: string;
  className?: string;
}

/** Controle segmentado de seleção única (ex.: Sistema · Claro · Escuro). */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  'aria-label': ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      aria-label={ariaLabel}
      onValueChange={(next) => {
        // Radix devolve "" ao desmarcar; seleção única obrigatória.
        if (next) onChange(next as T);
      }}
      className={cn('inline-flex w-full gap-1 rounded-2xl border border-line bg-surface p-1', className)}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className="min-h-11 flex-1 rounded-xl px-4 text-label text-fg-muted transition-[background-color,color] duration-(--duration-fast) hover:text-fg data-[state=on]:bg-brand data-[state=on]:font-bold data-[state=on]:text-on-brand"
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
