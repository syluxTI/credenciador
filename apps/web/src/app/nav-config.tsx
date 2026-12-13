import { hasAnyRole, ROLE_GROUPS, type Role } from '@credenciador/shared';
import {
  BarChart3,
  ClipboardCheck,
  Cpu,
  FileUp,
  Gauge,
  House,
  Package,
  ScrollText,
  Settings2,
  Ticket,
  UserCog,
  Wallet,
} from 'lucide-react';
import {
  IconClients,
  IconHome,
  IconQr,
  IconRanking,
  IconSales,
  type BottomBarItem,
  type NavItem,
} from '@/design-system';
import { DOOR_PATHS } from '@/features/door/use-door-paths';
import { HOME_PATH, type BarKind } from '@/features/auth/roles';

// ── Barra inferior por perfil (docs/mirante/README.md §5) ───────────────────
const HOME_ITEM: BottomBarItem = { to: HOME_PATH, label: 'Início', icon: <IconHome />, end: true };
const RANKING_ITEM: BottomBarItem = { to: '/ranking', label: 'Ranking', icon: <IconRanking /> };

/** Itens da barra (sem a coruja, que fica sempre no centro e leva à b.ia). */
export const BOTTOM_BAR_ITEMS: Record<BarKind, BottomBarItem[]> = {
  sales: [
    HOME_ITEM,
    { to: '/clientes', label: 'Clientes', icon: <IconClients /> },
    { to: '/vendas', label: 'Vendas', icon: <IconSales /> },
    RANKING_ITEM,
  ],
  cashier: [
    HOME_ITEM,
    { to: '/caixa', label: 'Caixa', icon: <Wallet /> },
    { to: '/clientes', label: 'Clientes', icon: <IconClients /> },
    RANKING_ITEM,
  ],
  credentialer: [
    HOME_ITEM,
    { to: '/credenciamento', label: 'Credenciar', icon: <IconQr /> },
    // Ajuste do PO (18/11): o credenciador também vê a lista de clientes; a barra comporta 4 itens + coruja.
    { to: DOOR_PATHS.customers, label: 'Clientes', icon: <IconClients /> },
  ],
};

export const ATENA_CENTER = { to: '/atena', label: 'b.ia, assistente do evento' } as const;

// ── Painel (computador: menu lateral; celular: menu no topo) ────────────────
export interface PanelNavItem extends NavItem {
  /** Perfis que veem o item (qualquer um). */
  roles: readonly Role[];
}

export const PANEL_MAIN: PanelNavItem[] = [
  { to: '/painel', label: 'Visão geral', icon: <Gauge />, end: true, roles: ROLE_GROUPS.ADMIN },
  { to: '/painel/credenciamento', label: 'Credenciamento', icon: <ClipboardCheck />, roles: ROLE_GROUPS.ADMIN },
  { to: '/painel/vendas', label: 'Vendas', icon: <BarChart3 />, roles: ROLE_GROUPS.REPORTS },
  { to: '/painel/equipe', label: 'Equipe', icon: <UserCog />, roles: ROLE_GROUPS.ADMIN },
  { to: '/painel/cardapio', label: 'Produtos', icon: <Package />, roles: ROLE_GROUPS.ADMIN },
];

export const PANEL_SETTINGS: PanelNavItem[] = [
  { to: '/painel/evento', label: 'Evento', icon: <Settings2 />, roles: ROLE_GROUPS.ADMIN },
  { to: '/painel/atena', label: 'b.ia', icon: <Cpu />, roles: ROLE_GROUPS.ADMIN },
  { to: '/painel/importacoes', label: 'Importações', icon: <FileUp />, roles: ROLE_GROUPS.ADMIN },
  { to: '/painel/ingressos', label: 'Ingressos', icon: <Ticket />, roles: ROLE_GROUPS.ADMIN },
  { to: '/painel/auditoria', label: 'Logs', icon: <ScrollText />, roles: ROLE_GROUPS.ADMIN },
];

export const PANEL_SHORTCUTS: PanelNavItem[] = [
  { to: HOME_PATH, label: 'Início do app', icon: <House />, roles: ROLE_GROUPS.ALL_STAFF },
];

/** Itens visíveis para os perfis informados (um líder, por exemplo, só vê Vendas). */
export function visiblePanelItems(items: readonly PanelNavItem[], roles: readonly Role[]): NavItem[] {
  return items
    .filter((item) => hasAnyRole(roles, item.roles))
    .map(({ roles: _roles, ...nav }) => nav);
}


export const HOME_NAV: NavItem = { to: HOME_PATH, label: 'Início do app', icon: <House /> };
