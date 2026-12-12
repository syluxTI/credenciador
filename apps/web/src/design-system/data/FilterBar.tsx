import type { ReactNode } from 'react';

/** Faixa de filtros responsiva: empilha no mobile e alinha em linha a partir de sm. */
export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label="Filtros"
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center [&>*]:sm:min-w-44 [&>[role=search]]:sm:flex-1"
    >
      {children}
    </div>
  );
}
