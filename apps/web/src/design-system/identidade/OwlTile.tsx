import { cn } from '../utils/cn';
import { IconChat } from './icons';

export type OwlTileSize = 'bar' | 'md' | 'lg';

const SIZES: Record<OwlTileSize, { box: number; radius: number; icone: number }> = {
  bar: { box: 58, radius: 20, icone: 26 },
  md: { box: 96, radius: 22, icone: 40 },
  lg: { box: 250, radius: 28, icone: 96 },
};

export interface OwlTileProps {
  size?: OwlTileSize;
  /** Linha de 1px em volta do ladrilho (padrão na barra inferior). */
  bordered?: boolean;
  className?: string;
}

/**
 * Marca da assistente: ladrilho de vidro com o ícone de conversa em traço 1,5.
 * Monocromático como todo o resto — o DS §09 não admite ícone colorido ou preenchido.
 */
export function OwlTile({ size = 'bar', bordered = size === 'bar', className }: OwlTileProps) {
  const { box, radius, icone } = SIZES[size];
  return (
    <span
      data-owl={size}
      className={cn('glass inline-grid shrink-0 place-items-center text-fg', !bordered && 'border-transparent', className)}
      style={{ width: box, height: box, borderRadius: radius }}
    >
      <IconChat size={icone} aria-hidden />
    </span>
  );
}
