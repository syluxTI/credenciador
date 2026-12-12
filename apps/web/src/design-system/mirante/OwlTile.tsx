import { cn } from '../utils/cn';

export type OwlTileSize = 'bar' | 'md' | 'lg';

const SIZES: Record<OwlTileSize, { box: number; radius: number }> = {
  bar: { box: 58, radius: 20 },
  md: { box: 96, radius: 24 },
  lg: { box: 250, radius: 32 },
};

export interface OwlTileProps {
  size?: OwlTileSize;
  /** Borda de 2 px laranja (padrão na barra inferior). */
  bordered?: boolean;
  className?: string;
}

/**
 * Coruja (mascote da Atena) em ladrilho escuro arredondado. A imagem tem fundo #131312 embutido, por isso o
 * ladrilho é escuro nos dois temas.
 */
export function OwlTile({ size = 'bar', bordered = size === 'bar', className }: OwlTileProps) {
  const { box, radius } = SIZES[size];
  return (
    <span
      data-owl={size}
      className={cn('inline-grid shrink-0 place-items-center overflow-hidden', className)}
      style={{
        width: box,
        height: box,
        borderRadius: radius,
        backgroundColor: '#131312',
        border: bordered ? '2px solid #ef8219' : undefined,
      }}
    >
      <img src="/brand/coruja_laranja.png" alt="" aria-hidden="true" draggable={false} className="size-[88%] object-contain" />
    </span>
  );
}
