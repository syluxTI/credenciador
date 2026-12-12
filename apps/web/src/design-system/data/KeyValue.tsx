import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface KeyValueProps {
  items: { label: ReactNode; value: ReactNode }[];
  columns?: 1 | 2;
  className?: string;
}

/** Lista de pares rótulo/valor (dl). */
export function KeyValue({ items, columns = 1, className }: KeyValueProps) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-4', columns === 2 && 'sm:grid-cols-2', className)}>
      {items.map((item, index) => (
        <div key={index} className="min-w-0">
          <dt className="text-overline uppercase text-fg-subtle">{item.label}</dt>
          <dd className="mt-1 break-words text-body text-fg">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
