/** Fragmentos de classe reutilizados pelos controles (todos baseados em tokens). */

/**
 * Campo do DS §06: padding 16px, raio 14-15px, borda 1px em alfa. No foco a borda vai a 100%
 * e o fundo clareia. Sem cor de marca: o anel de foco é a própria tinta.
 */
export const FILLED_CONTROL =
  'w-full rounded-md border border-line bg-[color-mix(in_srgb,var(--fg)_4%,transparent)] px-4 text-base text-fg ' +
  'placeholder:text-fg-subtle ' +
  'transition-[border-color,background-color,box-shadow] duration-(--duration-fast) ease-standard ' +
  'hover:border-line-strong ' +
  'focus-visible:border-(--fg) focus-visible:bg-[color-mix(in_srgb,var(--fg)_7%,transparent)] ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ' +
  'aria-invalid:border-(--danger) disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)';

/** Realce de hover para superfícies interativas (+6% de tinta). */
export const HOVER_TINT = 'hover:bg-[color-mix(in_srgb,var(--fg)_6%,transparent)]';

/** Estado pressed padrão: o toque encolhe de leve e volta pela curva assinatura. */
export const PRESSED = 'active:scale-[.96] active:duration-(--duration-instant)';
