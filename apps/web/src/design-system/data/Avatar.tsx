/* eslint-disable react-refresh/only-export-components -- exporta também helpers/constantes puros (sem impacto no HMR do design system) */
import { initials } from '@credenciador/shared';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../utils/cn';

/** Cores de sub-marca BRL (fundo + texto legível). Sem foto, as iniciais ficam sobre uma delas. */
export const AVATAR_COLORS = [
  { bg: '#93000e', fg: '#ffffff' }, // Vanguard
  { bg: '#314898', fg: '#ffffff' }, // Agape
  { bg: '#183870', fg: '#ffffff' }, // Match
  { bg: '#5ec3e6', fg: '#1d1d1b' }, // Salus
  { bg: '#ef8219', fg: '#1d1d1b' }, // Laranja Experience
  { bg: '#8bbf4a', fg: '#1d1d1b' }, // Verde Focus
] as const;

/** Escolha estável: o mesmo nome sempre cai na mesma cor. */
export function avatarColor(name: string): (typeof AVATAR_COLORS)[number] {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]!;
}

const avatarStyles = cva('inline-grid shrink-0 select-none place-items-center rounded-full font-bold', {
  variants: { size: { sm: 'size-8 text-caption', md: 'size-11 text-label', lg: 'size-14 text-title' } },
  defaultVariants: { size: 'md' },
});

export interface AvatarProps extends VariantProps<typeof avatarStyles> {
  name: string;
  className?: string;
}

/** Avatar com as iniciais do nome sobre uma cor de sub-marca. */
export function Avatar({ name, size, className }: AvatarProps) {
  const color = avatarColor(name);
  return (
    <span
      role="img"
      aria-label={name}
      className={cn(avatarStyles({ size }), className)}
      style={{ backgroundColor: color.bg, color: color.fg }}
    >
      <span aria-hidden="true">{initials(name)}</span>
    </span>
  );
}
