import { Search, X } from 'lucide-react';
import { forwardRef } from 'react';
import { Spinner } from '../feedback/Spinner';
import { cn } from '../utils/cn';
import { FILLED_CONTROL } from '../utils/tokens';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  loading?: boolean;
  autoFocus?: boolean;
  /** Nome acessível (campo de busca não tem rótulo visível). */
  label?: string;
  className?: string;
}

/** Campo de busca com ícone, indicador de carregamento e botão de limpar. */
export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  {
    value,
    onChange,
    placeholder = 'Buscar',
    loading = false,
    autoFocus = false,
    label = 'Buscar',
    className,
  },
  ref,
) {
  return (
    <div role="search" className={cn('relative', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 stroke-[1.75] text-fg-subtle"
      />
      <input
        ref={ref}
        type="search"
        aria-label={label}
        autoFocus={autoFocus}
        autoComplete="off"
        enterKeyHint="search"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          FILLED_CONTROL,
          'h-12 rounded-full pl-12 pr-12 [&::-webkit-search-cancel-button]:hidden',
        )}
      />
      <div className="absolute right-1.5 top-1/2 -translate-y-1/2">
        {loading ? (
          <span className="grid size-9 place-items-center">
            <Spinner size="sm" label="Buscando" />
          </span>
        ) : value ? (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => onChange('')}
            className="grid size-11 place-items-center rounded-full text-fg-muted hover:text-fg"
          >
            <X aria-hidden="true" className="size-5 stroke-[1.75]" />
          </button>
        ) : null}
      </div>
    </div>
  );
});
