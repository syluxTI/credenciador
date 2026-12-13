import type { ReactNode } from 'react';

export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label="Filtros"
      className={
        'flex flex-wrap items-end gap-2 ' +
        '[&>[role=search]]:basis-full [&>[role=search]]:sm:min-w-56 [&>[role=search]]:sm:flex-1 ' +
        '[&>:not([role=search])]:min-w-0 [&>:not([role=search])]:flex-1 [&>:not([role=search])]:basis-[calc(50%-0.25rem)] ' +
        '[&>:not([role=search])]:sm:basis-36'
      }
    >
      {children}
    </div>
  );
}
