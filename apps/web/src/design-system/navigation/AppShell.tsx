import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { MotionRoot } from '../utils/MotionRoot';

export interface AppShellProps {
  sidebar?: ReactNode;
  sidebarCollapsed?: boolean;
  bottomNav?: ReactNode;
  /** Largura máxima da coluna de conteúdo (sm 480 · md 720 · lg 1100 · full). */
  maxWidth?: 'sm' | 'md' | 'lg' | 'full';
  children: ReactNode;
}

const WIDTHS = {
  sm: 'max-w-[30rem]',
  md: 'max-w-[45rem]',
  lg: 'max-w-[68.75rem]',
  full: 'max-w-none',
} as const;

/**
 * Estrutura do app: fundo canvas (brilhos vêm do body), barra lateral (≥ lg), navegação inferior (oculta em ≥ lg
 * quando há sidebar) e área de conteúdo com safe-area.
 */
export function AppShell({ sidebar, sidebarCollapsed = false, bottomNav, maxWidth = 'lg', children }: AppShellProps) {
  return (
    <MotionRoot>
      <div className="min-h-dvh">
        <a
          href="#conteudo"
          className="sr-only-focusable fixed left-4 top-4 z-(--z-toast) rounded-full bg-surface px-4 py-2 text-label text-fg shadow-md"
        >
          Pular para o conteúdo
        </a>
        {sidebar}
        <div
          className={cn(
            sidebar && 'transition-[padding] duration-(--duration-slow) ease-standard',
            sidebar && (sidebarCollapsed ? 'lg:pl-[6.25rem]' : 'lg:pl-[17.5rem]'),
          )}
        >
          <main
            id="conteudo"
            tabIndex={-1}
            className={cn(
              'mx-auto w-full px-(--page-gutter) pb-[calc(7.5rem+var(--safe-bottom))] pt-[calc(1.25rem+var(--safe-top))] outline-none',
              sidebar && 'lg:pb-10',
              WIDTHS[maxWidth],
            )}
          >
            {children}
          </main>
        </div>
        {bottomNav ? <div className={cn(sidebar && 'lg:hidden')}>{bottomNav}</div> : null}
      </div>
    </MotionRoot>
  );
}
