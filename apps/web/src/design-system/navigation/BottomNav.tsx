import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { Fab } from '../actions/Fab';
import { cn } from '../utils/cn';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
}

export interface BottomNavProps {
  items: NavItem[];
  /** Ação central em destaque, posicionada entre os itens. */
  fab?: { to: string; label: string; icon: ReactNode; /** Ex.: destravar o áudio no gesto do toque. */ onClick?: () => void };
  className?: string;
}

function NavEntry({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      {...(item.end !== undefined ? { end: item.end } : {})}
      className={({ isActive }) =>
        cn(
          'flex min-h-14 min-w-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-2 text-nav transition-colors duration-(--duration-fast)',
          isActive ? 'font-bold text-brand-text' : 'text-fg-muted hover:text-fg',
        )
      }
    >
      {() => (
        <>
          <span
            aria-hidden="true"
            className={cn(
              'grid h-7 w-12 place-items-center transition-colors duration-(--duration-base) [&_svg]:size-6 [&_svg]:stroke-[1.8]',
            )}
          >
            {item.icon}
          </span>
          <span className="max-w-full truncate">{item.label}</span>
        </>
      )}
    </NavLink>
  );
}

/** Navegação inferior: barra flutuante sólida, FAB central opcional, respeita a safe-area. */
export function BottomNav({ items, fab, className }: BottomNavProps) {
  const half = fab ? Math.ceil(items.length / 2) : items.length;
  const left = items.slice(0, half);
  const right = items.slice(half);
  return (
    <nav
      aria-label="Navegação principal"
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-(--z-nav) px-4 pb-[max(0.75rem,var(--safe-bottom))]',
        className,
      )}
    >
      <div className="pointer-events-auto mx-auto flex h-[4.375rem] max-w-md items-center gap-1 rounded-3xl border border-line bg-surface px-2">
        {left.map((item) => (
          <NavEntry key={item.to} item={item} />
        ))}
        {fab ? (
          <Fab asChild label={fab.label} icon={fab.icon} className="-mt-8 mx-1">
            <NavLink to={fab.to} {...(fab.onClick ? { onClick: fab.onClick } : {})} />
          </Fab>
        ) : null}
        {right.map((item) => (
          <NavEntry key={item.to} item={item} />
        ))}
      </div>
    </nav>
  );
}
