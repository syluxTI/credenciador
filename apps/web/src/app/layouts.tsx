import { LogOut, User } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router';
import { AppShell, cn, HorsePassBottomBar, Logo, Sidebar, Switch, type NavItem } from '@/design-system';
import { resolveTheme, useTheme } from '@/lib/theme';
import { barKindFor } from '@/features/auth/roles';
import { useLogout, useSession } from '@/features/auth/session';
import { PageTransition } from './PageTransition';
import {
  ATENA_CENTER,
  BOTTOM_BAR_ITEMS,
  HOME_NAV,
  PANEL_MAIN,
  PANEL_SETTINGS,
  PANEL_SHORTCUTS,
  visiblePanelItems,
} from './nav-config';
import { SettingsButton } from '@/features/admin-settings/SettingsMenu';

const page = (
  <PageTransition>
    <Outlet />
  </PageTransition>
);

/** Barra inferior do perfil da pessoa logada (a "maior" área vence: vendas > caixa > credenciamento). */
export function RoleBottomBar() {
  const { roles } = useSession();
  return <HorsePassBottomBar items={BOTTOM_BAR_ITEMS[barKindFor(roles)]} center={ATENA_CENTER} />;
}

/** Layout das telas da equipe no celular: coluna estreita, barra inferior flutuante com a coruja no centro. */
export function AppLayout() {
  return (
    <AppShell maxWidth="md" bottomNav={<RoleBottomBar />}>
      {page}
    </AppShell>
  );
}

// ── Painel (computador: menu lateral; celular: menu no topo) ────────────────
function BrandHeader({ glyphOnly = false }: { glyphOnly?: boolean }) {
  return <Logo height={17} glyphOnly={glyphOnly} />;
}

const RAIL_BUTTON =
  'grid size-10 shrink-0 place-items-center rounded-xl text-fg-muted ' +
  'hover:bg-[color-mix(in_srgb,transparent,var(--fg)_6%)] hover:text-fg [&_svg]:size-[18px] [&_svg]:stroke-[1.75]';

function ThemeSwitch({ collapsed }: { collapsed: boolean }) {
  const { theme, setTheme } = useTheme();
  const claro = resolveTheme(theme) === 'light';
  return (
    <div className={cn('flex items-center gap-2', collapsed ? 'scale-75 justify-center' : 'justify-between px-1')}>
      {collapsed ? null : <span className="text-label text-fg-muted">Tema claro</span>}
      <Switch
        checked={claro}
        onCheckedChange={(ligado) => setTheme(ligado ? 'light' : 'dark')}
        aria-label="Tema claro"
        className="min-h-0"
      />
    </div>
  );
}

function SidebarFooter({ collapsed }: { collapsed: boolean }) {
  const { user } = useSession();
  const logout = useLogout();
  return (
    <div className="flex flex-col gap-2">
      {user && !collapsed ? <p className="truncate px-1 text-label text-fg">{user.displayName}</p> : null}
      <div className={cn('flex items-center gap-1', collapsed ? 'flex-col' : 'justify-start')}>
        <NavLink to="/perfil" aria-label="Perfil" title="Perfil" className={RAIL_BUTTON}>
          <User aria-hidden="true" />
        </NavLink>
        <SettingsButton kind="rail" />
        <button
          type="button"
          aria-label="Sair"
          title="Sair"
          disabled={logout.isPending}
          onClick={() => logout.mutate()}
          className={cn(RAIL_BUTTON, 'disabled:opacity-(--opacity-disabled)')}
        >
          <LogOut aria-hidden="true" />
        </button>
      </div>
      <ThemeSwitch collapsed={collapsed} />
    </div>
  );
}

/** Menu horizontal do topo (telas abaixo de 1024 px, onde não há menu lateral). */
function PanelTopMenu({ items }: { items: NavItem[] }) {
  return (
    <nav aria-label="Menu do painel" className="-mx-(--page-gutter) mb-4 lg:hidden">
      <ul className="flex gap-2 overflow-x-auto px-(--page-gutter) pb-1">
        <li className="shrink-0 empty:hidden">
          <SettingsButton kind="chip" />
        </li>
        {items.map((item) => (
          <li key={item.to} className="shrink-0">
            <NavLink
              to={item.to}
              {...(item.end !== undefined ? { end: item.end } : {})}
              className={({ isActive }) =>
                cn(
                  'flex min-h-11 items-center gap-2 rounded-full border px-4 text-label [&_svg]:size-4',
                  isActive ? 'border-transparent bg-brand-soft font-bold text-brand-text' : 'border-line text-fg-muted',
                )
              }
            >
              {item.icon}
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Layout do Painel: menu lateral no computador (≥ 1024 px), menu no topo em tela pequena. O menu mostra só o que
 * os perfis da pessoa podem abrir. A autorização de verdade é a da API e a das guardas de rota.
 */
const MENU_COMPRIMIDO_KEY = 'horsepass.menu-comprimido';

function leMenuComprimido(): boolean {
  try {
    return localStorage.getItem(MENU_COMPRIMIDO_KEY) === 'sim';
  } catch {
    return false;
  }
}

export function PanelLayout(): ReactNode {
  const { roles } = useSession();
  const [comprimido, setComprimido] = useState(leMenuComprimido);
  const alternarMenu = () => {
    setComprimido((anterior) => {
      const proximo = !anterior;
      try {
        localStorage.setItem(MENU_COMPRIMIDO_KEY, proximo ? 'sim' : 'nao');
      } catch {
        void 0;
      }
      return proximo;
    });
  };
  const main = visiblePanelItems(PANEL_MAIN, roles);
  const settings = visiblePanelItems(PANEL_SETTINGS, roles);
  const shortcuts = visiblePanelItems(PANEL_SHORTCUTS, roles);
  const groups = [
    { label: 'Painel', items: main },
    ...(settings.length > 0 ? [{ label: 'Configurações', items: settings }] : []),
    { label: 'Atalhos', items: shortcuts },
  ];
  return (
    <AppShell
      maxWidth="lg"
      sidebarCollapsed={comprimido}
      sidebar={
        <Sidebar
          header={<BrandHeader glyphOnly={comprimido} />}
          groups={groups}
          footer={<SidebarFooter collapsed={comprimido} />}
          collapsed={comprimido}
          onToggleCollapsed={alternarMenu}
        />
      }
    >
      <PanelTopMenu items={[HOME_NAV, ...main, ...settings]} />
      {page}
    </AppShell>
  );
}


/** Páginas públicas (abertura, login, convite): só a transição entre telas. */
export function PublicLayout() {
  return page;
}

/** Tela cheia sem navegação (Bem-vindo, Telão). */
export function FullScreenLayout() {
  return <Outlet />;
}

