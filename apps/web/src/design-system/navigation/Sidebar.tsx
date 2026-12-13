import { Ticket } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { cn } from '../utils/cn';
import type { NavItem } from './BottomNav';

export interface SidebarProps {
  header?: ReactNode;
  groups: { label?: string; items: NavItem[] }[];
  footer?: ReactNode;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  className?: string;
}

export function Sidebar({
  header,
  groups,
  footer,
  collapsed = false,
  onToggleCollapsed,
  className,
}: SidebarProps) {
  return (
    <aside
      data-comprimido={collapsed ? 'sim' : 'nao'}
      className={cn(
        'glass-float fixed top-3 bottom-3 left-3 z-(--z-nav) hidden flex-col gap-3 rounded-3xl p-3 lg:flex',
        'transition-[width] duration-(--duration-slow) ease-standard',
        collapsed ? 'w-[4.75rem]' : 'w-64',
        className,
      )}
    >
      {header ? (
        <div className={cn('shrink-0 pt-1', collapsed ? 'grid place-items-center' : 'px-2')}>{header}</div>
      ) : null}

      <nav aria-label="Navegação principal" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto">
        {groups.map((group, index) => (
          <div key={group.label ?? index} className="flex flex-col gap-1">
            {group.label && !collapsed ? (
              <p className="px-3 pb-1 text-overline uppercase text-fg-subtle">{group.label}</p>
            ) : null}
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                {...(item.end !== undefined ? { end: item.end } : {})}
                title={collapsed ? item.label : undefined}
                aria-label={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-11 items-center gap-3 rounded-xl text-body transition-colors duration-(--duration-fast) [&_svg]:size-5 [&_svg]:stroke-[1.75]',
                    collapsed ? 'justify-center px-0' : 'px-3',
                    isActive
                      ? 'bg-brand-soft font-bold text-brand-text'
                      : 'text-fg-muted hover:bg-[color-mix(in_srgb,transparent,var(--fg)_6%)] hover:text-fg',
                  )
                }
              >
                <span aria-hidden="true" className="contents">
                  {item.icon}
                </span>
                {collapsed ? null : item.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {footer ? <div className="shrink-0 border-t border-line pt-3">{footer}</div> : null}

      {onToggleCollapsed ? (
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Abrir o menu lateral' : 'Comprimir o menu lateral'}
          title={collapsed ? 'Abrir o menu lateral' : 'Comprimir o menu lateral'}
          className={
            'lente absolute top-1/2 -right-3.5 grid size-7 -translate-y-1/2 place-items-center rounded-full ' +
            'text-fg-muted transition-[transform,background-color,color] duration-(--duration-slow) ease-standard ' +
            'hover:bg-(--fg) hover:text-(--canvas) [&_svg]:size-3.5 [&_svg]:stroke-[1.5]'
          }
        >
          <Ticket aria-hidden="true" />
        </button>
      ) : null}
    </aside>
  );
}
