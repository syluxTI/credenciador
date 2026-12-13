import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { cn } from '../utils/cn';
import { OwlTile } from './OwlTile';

export interface BottomBarItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
}

export interface HorsePassBottomBarProps {
  /** Itens configuráveis por perfil. Com `center`, são divididos igualmente à esquerda e à direita da ação central. */
  items: BottomBarItem[];
  /** Ação central (assistente), 30 px acima da barra. */
  center?: { to: string; label: string; onClick?: () => void };
  className?: string;
}

/**
 * Item da nav. DS §06: o ativo ganha uma pílula de 10% da própria tinta atrás do link,
 * com a borda e o texto subindo a 100%; os demais ficam no degrau de 62%.
 */
function Entry({ item }: { item: BottomBarItem }) {
  return (
    <NavLink
      to={item.to}
      {...(item.end !== undefined ? { end: item.end } : {})}
      className={({ isActive }) =>
        cn(
          'relative flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-1 rounded-full py-2 ' +
            'text-nav transition-colors duration-(--duration-fast) ease-standard [&_svg]:size-5 [&_svg]:stroke-[1.5]',
          isActive ? 'bg-brand-soft text-fg' : 'text-fg-muted hover:text-fg',
        )
      }
    >
      <span aria-hidden="true" className="grid place-items-center">
        {item.icon}
      </span>
      <span className="max-w-full truncate">{item.label}</span>
    </NavLink>
  );
}

/**
 * Barra inferior flutuante em pílula (DS §06): vidro com blur, 16 px das bordas e 20 do fundo.
 * A ação central sobe 30 px.
 */
export function HorsePassBottomBar({ items, center, className }: HorsePassBottomBarProps) {
  const half = center ? Math.ceil(items.length / 2) : items.length;
  return (
    <nav
      aria-label="Navegação principal"
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-(--z-nav) px-4 pb-[max(1.25rem,var(--safe-bottom))]',
        className,
      )}
    >
      <div
        data-testid="horsepass-bottom-bar"
        className="glass-float pointer-events-auto relative mx-auto flex h-[70px] max-w-md items-center rounded-full px-2"
      >
        {items.slice(0, half).map((item) => (
          <Entry key={item.to} item={item} />
        ))}
        {center ? (
          <NavLink
            to={center.to}
            aria-label={center.label}
            {...(center.onClick ? { onClick: center.onClick } : {})}
            className="relative -mt-[30px] mx-1 shrink-0 rounded-[20px] transition-transform duration-(--duration-slow) ease-standard hover:scale-[1.06] active:scale-[.97]"
            data-testid="horsepass-bottom-bar-center"
          >
            <OwlTile size="bar" />
          </NavLink>
        ) : null}
        {items.slice(half).map((item) => (
          <Entry key={item.to} item={item} />
        ))}
      </div>
    </nav>
  );
}
