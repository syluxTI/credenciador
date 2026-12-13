/* eslint-disable react-refresh/only-export-components -- exporta também helpers/constantes puros (sem impacto no HMR do design system) */
import { initials } from '@credenciador/shared';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../utils/cn';

/**
 * Degraus do avatar na escada de opacidade (DS §02): a monocromia não admite uma paleta de
 * cores por pessoa, então a diferenciação vem do degrau da superfície, não do matiz.
 * Os quatro degraus mantêm o contraste AA com o texto indicado em cada um.
 */
export const AVATAR_COLORS = [
  { bg: 'var(--fg)', fg: 'var(--canvas)' },
  { bg: 'var(--t62)', fg: 'var(--canvas)' },
  { bg: 'var(--surface-muted)', fg: 'var(--fg)' },
  { bg: 'transparent', fg: 'var(--fg)' },
] as const;

/** Escolha estável: o mesmo nome sempre cai no mesmo degrau. */
export function avatarColor(name: string): (typeof AVATAR_COLORS)[number] {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]!;
}

const avatarStyles = cva('inline-grid shrink-0 select-none place-items-center rounded-full font-medium', {
  variants: { size: { sm: 'size-8 text-caption', md: 'size-11 text-label', lg: 'size-14 text-title' } },
  defaultVariants: { size: 'md' },
});

export interface AvatarProps extends VariantProps<typeof avatarStyles> {
  name: string;
  className?: string;
}

/** Avatar com as iniciais do nome sobre um degrau da escada de opacidade. */
export function Avatar({ name, size, className }: AvatarProps) {
  const color = avatarColor(name);
  const vazio = color.bg === 'transparent';
  return (
    <span
      role="img"
      aria-label={name}
      className={cn(avatarStyles({ size }), vazio && 'border border-line', className)}
      style={{ backgroundColor: color.bg, color: color.fg }}
    >
      <span aria-hidden="true">{initials(name)}</span>
    </span>
  );
}
