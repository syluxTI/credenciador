import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router';
import { AppShell, Button, cn, MiranteBottomBar, Sidebar, type NavItem } from '@/design-system';
import { barKindFor } from '@/features/auth/roles';
import { useLogout, useSession } from '@/features/auth/session';
import { Logo } from './Logo';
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
  return <MiranteBottomBar items={BOTTOM_BAR_ITEMS[barKindFor(roles)]} center={ATENA_CENTER} />;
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
function BrandHeader() {
  return (
    <div className="flex items-center gap-3">
      <Logo size={32} />
      <span className="text-h3 text-fg">Mirante</span>
    </div>
  );
}

function SidebarFooter() {
  const { user } = useSession();
  const logout = useLogout();
  return (
    <div className="flex flex-col gap-2">
      <SettingsButton kind="sidebar" />
      {user ? <p className="truncate px-1 text-label text-fg">{user.displayName}</p> : null}
      <Button
        variant="ghost"
        size="sm"
        fullWidth
        leftIcon={<LogOut />}
        loading={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Sair
      </Button>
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
export function PanelLayout(): ReactNode {
  const { roles } = useSession();
  const main = visiblePanelItems(PANEL_MAIN, roles);
  const settings = visiblePanelItems(PANEL_SETTINGS, roles);
  const shortcuts = visiblePanelItems(PANEL_SHORTCUTS, roles);
  const groups = [
    { label: 'Painel', items: main },
    ...(settings.length > 0 ? [{ label: 'Configurações', items: settings }] : []),
    { label: 'Atalhos', items: shortcuts },
  ];
  return (
    <AppShell maxWidth="lg" sidebar={<Sidebar header={<BrandHeader />} groups={groups} footer={<SidebarFooter />} />}>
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

