import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import type { KeyboardEvent, ReactNode } from 'react';
import { EmptyState } from '../feedback/EmptyState';
import { Skeleton } from '../feedback/Skeleton';
import { cn } from '../utils/cn';
import { useMediaQuery } from '../utils/useMediaQuery';

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  sortable?: boolean;
  className?: string;
  hideBelow?: 'md' | 'lg';
}

export interface DataTableSort {
  key: string;
  direction: 'asc' | 'desc';
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  skeletonRows?: number;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  sort?: DataTableSort;
  onSortChange?: (sort: DataTableSort) => void;
  /** Conteúdo do cartão abaixo de md. Padrão: primeira coluna como título + demais como rótulo/valor. */
  mobileCard?: (row: T) => ReactNode;
  /** Nome acessível da tabela. */
  caption?: string;
}

/** Tabela a partir de md; lista de cartões abaixo. Estados: carregando (skeleton), vazio e conteúdo. */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  skeletonRows = 5,
  empty,
  onRowClick,
  sort,
  onSortChange,
  mobileCard,
  caption,
}: DataTableProps<T>) {
  const isMd = useMediaQuery('(min-width: 768px)');
  const isLg = useMediaQuery('(min-width: 1024px)');
  const visible = columns.filter((c) => !(c.hideBelow === 'md' && !isMd) && !(c.hideBelow === 'lg' && !isLg));
  const showEmpty = !loading && rows.length === 0;
  const emptyNode = empty ?? <EmptyState title="Nada por aqui" description="Nenhum registro encontrado." />;

  const rowKeyDown = (event: KeyboardEvent<HTMLElement>, row: T) => {
    if (onRowClick && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      onRowClick(row);
    }
  };

  const toggleSort = (column: DataTableColumn<T>) => {
    if (!column.sortable || !onSortChange) return;
    const direction = sort?.key === column.key && sort.direction === 'asc' ? 'desc' : 'asc';
    onSortChange({ key: column.key, direction });
  };

  if (!isMd) {
    return (
      <div aria-busy={loading || undefined} className="flex flex-col gap-3">
        {loading
          ? Array.from({ length: skeletonRows }, (_, i) => (
              <div key={i} className="glass flex flex-col gap-2 rounded-xl p-4">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ))
          : null}
        {showEmpty ? <div className="glass rounded-xl">{emptyNode}</div> : null}
        {!loading && rows.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {rows.map((row) => (
              <li
                key={rowKey(row)}
                tabIndex={onRowClick ? 0 : undefined}
                role={onRowClick ? 'button' : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={(event) => rowKeyDown(event, row)}
                className={cn('glass rounded-xl p-4', onRowClick && 'cursor-pointer active:scale-[.99]')}
              >
                {mobileCard ? (
                  mobileCard(row)
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <div className="text-title text-fg">{columns[0]?.cell(row)}</div>
                    {columns.slice(1).map((column) => (
                      <div key={column.key} className="flex items-start justify-between gap-3 text-body">
                        <span className="shrink-0 text-caption text-fg-subtle">{column.header}</span>
                        <span className="min-w-0 text-right text-fg">{column.cell(row)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }

  return (
    <div
      aria-busy={loading || undefined}
      className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm"
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-body">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead>
            <tr className="border-b border-line bg-surface-muted">
              {visible.map((column) => {
                const active = sort?.key === column.key;
                const ariaSort = column.sortable
                  ? active
                    ? sort.direction === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={cn('px-4 py-3 text-overline uppercase text-fg-subtle', column.className)}
                  >
                    {column.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(column)}
                        className="-mx-2 inline-flex min-h-9 items-center gap-1 rounded-full px-2 uppercase hover:text-fg"
                      >
                        {column.header}
                        {active ? (
                          sort.direction === 'asc' ? (
                            <ArrowUp aria-hidden="true" className="size-3.5" />
                          ) : (
                            <ArrowDown aria-hidden="true" className="size-3.5" />
                          )
                        ) : (
                          <ChevronsUpDown aria-hidden="true" className="size-3.5 opacity-60" />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: skeletonRows }, (_, i) => (
                  <tr key={i} className="border-b border-line last:border-0">
                    {visible.map((column) => (
                      <td key={column.key} className="px-4 py-4">
                        <Skeleton className="h-4 w-full max-w-40" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => (
                  <tr
                    key={rowKey(row)}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    onKeyDown={(event) => rowKeyDown(event, row)}
                    className={cn(
                      'border-b border-line last:border-0',
                      onRowClick &&
                        'cursor-pointer transition-colors duration-(--duration-fast) hover:bg-[color-mix(in_srgb,transparent,var(--fg)_4%)]',
                    )}
                  >
                    {visible.map((column) => (
                      <td
                        key={column.key}
                        className={cn('px-4 py-3.5 align-middle text-fg', column.className)}
                      >
                        {column.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      {showEmpty ? emptyNode : null}
    </div>
  );
}
