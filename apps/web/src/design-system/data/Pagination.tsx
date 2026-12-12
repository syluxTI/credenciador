import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from '../actions/IconButton';

export interface PaginationProps {
  page: number;
  totalPages: number;
  total?: number;
  onPageChange: (page: number) => void;
}

/** Paginação: anterior/próxima + posição ("Página 2 de 9") e total de registros. */
export function Pagination({ page, totalPages, total, onPageChange }: PaginationProps) {
  const pages = Math.max(1, totalPages);
  return (
    <nav aria-label="Paginação" className="flex items-center justify-between gap-3">
      <p className="text-label text-fg-muted" aria-live="polite">
        Página <span className="font-mono tabular-nums text-fg">{page}</span> de{' '}
        <span className="font-mono tabular-nums">{pages}</span>
        {total !== undefined ? (
          <span className="hidden sm:inline"> · {total.toLocaleString('pt-BR')} registros</span>
        ) : null}
      </p>
      <div className="flex items-center gap-2">
        <IconButton
          label="Página anterior"
          icon={<ChevronLeft />}
          variant="secondary"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        />
        <IconButton
          label="Próxima página"
          icon={<ChevronRight />}
          variant="secondary"
          disabled={page >= pages}
          onClick={() => onPageChange(page + 1)}
        />
      </div>
    </nav>
  );
}
