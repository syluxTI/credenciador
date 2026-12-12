import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { cn } from '../utils/cn';
import type { NavItem } from './BottomNav';

export interface SidebarProps {
  header?: ReactNode;
  groups: { label?: string; items: NavItem[] }[];
  footer?: ReactNode;
  className?: string;
}

/** Painel lateral sólido (visível a partir de lg). */
export function Sidebar({ header, groups, footer, className }: SidebarProps) {
  return (
    <aside
      className={cn(
        'glass-float fixed bottom-3 left-3 top-3 z-(--z-nav) hidden w-64 flex-col gap-4 overflow-y-auto rounded-3xl p-4 lg:flex',
        className,
      )}
    >
      {header ? <div className="px-1 pt-1">{header}</div> : null}
      <nav aria-label="Navegação principal" className="flex flex-1 flex-col gap-5">
        {groups.map((group, index) => (
          <div key={group.label ?? index} className="flex flex-col gap-1">
            {group.label ? (
              <p className="px-3 pb-1 text-overline uppercase text-fg-subtle">{group.label}</p>
            ) : null}
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                {...(item.end !== undefined ? { end: item.end } : {})}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-11 items-center gap-3 rounded-xl px-3 text-body transition-colors duration-(--duration-fast) [&_svg]:size-5 [&_svg]:stroke-[1.75]',
                    isActive
                      ? 'bg-brand-soft font-bold text-brand-text'
                      : 'text-fg-muted hover:bg-[color-mix(in_srgb,transparent,var(--fg)_6%)] hover:text-fg',
                  )
                }
              >
                <span aria-hidden="true" className="contents">
                  {item.icon}
                </span>
                {item.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      {footer ? <div className="border-t border-line pt-3">{footer}</div> : null}
    </aside>
  );
}
