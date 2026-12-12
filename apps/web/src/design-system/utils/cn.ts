import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge precisa conhecer a escala tipográfica PRÓPRIA do design system (tokens --text-* em
 * styles/tokens.css). Sem isso, "text-title" e "text-cta-text" caem no mesmo grupo (cor) e o merge
 * descarta a cor do texto — foi o que deixou o rótulo dos botões ilegível no tema escuro.
 */
export const FONT_SIZE_TOKENS = [
  'display',
  'h1',
  'h2',
  'h3',
  'title',
  'body-lg',
  'body',
  'label',
  'caption',
  'overline',
] as const;

const twMerge = extendTailwindMerge({
  extend: {
    theme: { text: [...FONT_SIZE_TOKENS] },
  },
});

/** Junta classes condicionais (clsx) resolvendo conflitos do Tailwind (tailwind-merge). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
