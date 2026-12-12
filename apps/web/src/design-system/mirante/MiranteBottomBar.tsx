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

export interface MiranteBottomBarProps {
  /** Itens configuráveis por perfil. Com `center`, são divididos igualmente à esquerda e à direita da coruja. */
  items: BottomBarItem[];
  /** Ação central (coruja da Atena), 30 px acima da barra. */
  center?: { to: string; label: string; onClick?: () => void };
  className?: string;
}

function Entry({ item }: { item: BottomBarItem }) {
  return (
    <NavLink
      to={item.to}
      {...(item.end !== undefined ? { end: item.end } : {})}
      className={({ isActive }) =>
        cn(
          'flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 text-nav transition-colors duration-(--duration-fast)',
          isActive ? 'font-bold' : 'font-semibold hover:text-fg',
        )
      }
      style={({ isActive }) => ({ color: isActive ? 'var(--act)' : 'var(--mu)' })}
    >
      <span aria-hidden="true" className="grid place-items-center [&_svg]:size-6">
        {item.icon}
      </span>
      <span className="max-w-full truncate">{item.label}</span>
    </NavLink>
  );
}

/**
 * Barra inferior flutuante: 16 px das bordas, 20 do fundo, altura 70, fundo de superfície, raio 24. A coruja no
 * centro sobe 30 px, em ladrilho com borda laranja.
 */
export function MiranteBottomBar({ items, center, className }: MiranteBottomBarProps) {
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
        data-testid="mirante-bottom-bar"
        className="pointer-events-auto relative mx-auto flex h-[70px] max-w-md items-center rounded-3xl border border-line bg-surface px-2"
      >
        {items.slice(0, half).map((item) => (
          <Entry key={item.to} item={item} />
        ))}
        {center ? (
          <NavLink
            to={center.to}
            aria-label={center.label}
            {...(center.onClick ? { onClick: center.onClick } : {})}
            className="relative -mt-[30px] mx-1 shrink-0 rounded-[20px] active:scale-[.97]"
            data-testid="mirante-bottom-bar-center"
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
