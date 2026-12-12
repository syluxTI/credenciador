/** Fragmentos de classe reutilizados pelos controles (todos baseados em tokens). */

/** Superfície "preenchida" de campos: cinza-claro, sem borda, anel de foco/erro via borda. */
export const FILLED_CONTROL =
  'w-full rounded-md border border-line-control bg-surface-muted px-4 text-base text-fg placeholder:text-fg-subtle ' +
  'transition-[border-color,background-color,box-shadow] duration-(--duration-fast) ease-standard ' +
  'hover:bg-[color-mix(in_srgb,var(--surface-muted),var(--fg)_4%)] ' +
  'focus-visible:border-focus focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ' +
  'aria-invalid:border-danger disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled) disabled:hover:bg-surface-muted';

/** Realce de hover para superfícies interativas (+4% de tinta). */
export const HOVER_TINT = 'hover:bg-[color-mix(in_srgb,var(--surface-muted),var(--fg)_6%)]';

/** Estado pressed padrão. */
export const PRESSED = 'active:scale-[.98] active:duration-(--duration-instant)';
