import { ROLE_GROUPS } from '@credenciador/shared';
import type { ComponentType } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { NotFoundPage, ErrorPage } from './ErrorPage';
import { AppLayout, FullScreenLayout, PanelLayout, PublicLayout } from './layouts';
import { RequireRoles } from './guards';
import { RootLayout } from './RootLayout';

type PageModule = { default: ComponentType };

/** Carregamento sob demanda: cada página vira um chunk. */
const page = (load: () => Promise<PageModule>): Pick<RouteObject, 'lazy'> => ({
  lazy: async () => ({ Component: (await load()).default }),
});

/** Perfis que montam pedido: vendedor/líder/admin com a própria tag; caixa/admin com `?direto=1` (a API confere). */
const ORDER_ROLES = [...ROLE_GROUPS.SALES, ...ROLE_GROUPS.CASHIER_DESK] as const;

/**
 * Rotas do Mirante (docs/mirante/README.md §4). Cada fatia substitui o arquivo da própria página; os caminhos,
 * as guardas por grupo de perfis e os layouts são da fundação. O backend é quem autoriza de fato.
 */
export const appRoutes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      // ── públicas ──
      {
        element: <PublicLayout />,
        children: [
          { index: true, ...page(() => import('@/features/opening/pages/OpeningPage')) },
          { path: 'entrar', ...page(() => import('@/features/auth/pages/LoginPage')) },
          { path: 'convite', ...page(() => import('@/features/auth/pages/InviteAcceptPage')) },
          { path: 'formulario', ...page(() => import('@/features/order-form/pages/OrderFormPage')) },
          { path: 'instalar', ...page(() => import('@/features/pwa/pages/InstallPage')) },
        ],
      },

      // ── autenticada, sem perfil específico, sem barra ──
      {
        element: <RequireRoles />,
        children: [
          {
            element: <FullScreenLayout />,
            children: [
              { path: 'bem-vindo', ...page(() => import('@/features/opening/pages/WelcomePage')) },
              {
                path: 'alterar-senha',
                ...page(() => import('@/features/account/pages/ChangePasswordRequiredPage')),
              },
            ],
          },
        ],
      },

      // ── Telão: tela cheia, sempre escuro ──
      {
        element: <RequireRoles group="ALL_STAFF" />,
        children: [
          {
            element: <FullScreenLayout />,
            children: [{ path: 'telao', ...page(() => import('@/features/wallboard/pages/WallboardPage')) }],
          },
        ],
      },

      // ── app da equipe (celular): barra inferior por perfil ──
      {
        element: <RequireRoles group="ALL_STAFF" />,
        children: [
          {
            element: <AppLayout />,
            children: [
              { path: 'inicio', ...page(() => import('@/features/home/pages/HomePage')) },
              { path: 'cardapio', ...page(() => import('@/features/catalog/pages/CatalogPage')) },
              { path: 'ranking', ...page(() => import('@/features/ranking/pages/RankingPage')) },
              { path: 'atena', ...page(() => import('@/features/assistant/pages/AssistantPage')) },
              { path: 'avisos', ...page(() => import('@/features/notices/pages/NoticesPage')) },
              { path: 'cronograma', ...page(() => import('@/features/schedule/pages/SchedulePage')) },
              { path: 'perfil', ...page(() => import('@/features/profile/pages/ProfilePage')) },
            ],
          },
        ],
      },
      {
        element: <RequireRoles group="ALL_STAFF" />,
        children: [
          {
            element: <AppLayout />,
            children: [{ path: 'clientes/novo', ...page(() => import('@/features/customers/pages/NewCustomerPage')) }],
          },
        ],
      },
      {
        element: <RequireRoles group="CLIENT_DESK" />,
        children: [
          {
            element: <AppLayout />,
            children: [
              { path: 'clientes', ...page(() => import('@/features/participants/pages/ParticipantsPage')) },
              {
                path: 'clientes/:customerId',
                ...page(() => import('@/features/participants/pages/ParticipantPage')),
              },
              {
                path: 'clientes/:customerId/whatsapp',
                ...page(() => import('@/features/whatsapp/pages/WhatsappPage')),
              },
              { path: 'pedidos/:orderId', ...page(() => import('@/features/orders/pages/OrderPage')) },
              {
                path: 'pedidos/:orderId/pagamento',
                ...page(() => import('@/features/cashier/pages/PaymentPage')),
              },
            ],
          },
        ],
      },
      {
        element: <RequireRoles roles={ORDER_ROLES} />,
        children: [
          {
            element: <AppLayout />,
            // Rota estática antes da dinâmica `pedidos/:orderId` (o React Router ranqueia, mas fica explícito).
            children: [{ path: 'pedidos/novo', ...page(() => import('@/features/orders/pages/NewOrderPage')) }],
          },
          {
            element: <RequireRoles group="ADMIN" />,
            children: [{ path: 'pedidos/manual', ...page(() => import('@/features/orders/pages/ManualSalePage')) }],
          },
        ],
      },
      {
        element: <RequireRoles group="CASHIER_DESK" />,
        children: [
          {
            element: <AppLayout />,
            children: [{ path: 'caixa', ...page(() => import('@/features/cashier/pages/CashierPage')) }],
          },
        ],
      },
      {
        element: <RequireRoles group="MY_SALES" />,
        children: [
          {
            element: <AppLayout />,
            children: [{ path: 'vendas', ...page(() => import('@/features/my-sales/pages/MySalesPage')) }],
          },
        ],
      },
      {
        element: <RequireRoles group="CHECKIN" />,
        children: [
          {
            element: <AppLayout />,
            children: [
              { path: 'credenciamento', ...page(() => import('@/features/door/pages/ScannerPage')) },
              { path: 'credenciamento/buscar', ...page(() => import('@/features/door/pages/DoorSearchPage')) },
              { path: 'credenciamento/clientes', ...page(() => import('@/features/door/pages/DoorCustomersPage')) },
              { path: 'credenciamento/impressao', ...page(() => import('@/features/door/pages/PrintHostPage')) },
              // Endereço antigo (atalhos do Chrome criados antes de 18/11): leva ao novo.
              { path: 'credenciamento/impressora', element: <Navigate to="/credenciamento/impressao" replace /> },
              { path: 'credenciamento/ingresso/:ticketId', ...page(() => import('@/features/door/pages/DoorTicketPage')) },
            ],
          },
        ],
      },
      {
        element: <RequireRoles group="APPROVERS" />,
        children: [
          {
            element: <AppLayout />,
            children: [{ path: 'aprovacoes', ...page(() => import('@/features/approvals/pages/ApprovalsPage')) }],
          },
        ],
      },

      // ── Painel (computador: menu lateral; celular: menu no topo) ──
      {
        path: 'painel',
        element: <RequireRoles group="REPORTS" />,
        children: [
          {
            element: <PanelLayout />,
            children: [
              // LEADER (REPORTS/APPROVERS) só abre vendas e aprovações; o resto é ADMIN.
              { path: 'vendas', ...page(() => import('@/features/panel/pages/SalesReportPage')) },
              {
                path: 'aprovacoes',
                ...page(() => import('@/features/approvals/pages/ApprovalsPage')),
              },
              {
                element: <RequireRoles group="ADMIN" />,
                children: [
                  { index: true, ...page(() => import('@/features/panel/pages/OverviewPage')) },
                  {
                    path: 'credenciamento',
                    ...page(() => import('@/features/panel/pages/CheckinReportPage')),
                  },
                  { path: 'financeiro', ...page(() => import('@/features/finance/pages/FinancePage')) },
                  { path: 'contratos', ...page(() => import('@/features/contracts/pages/ContractsPage')) },
                  { path: 'equipe', ...page(() => import('@/features/team/pages/TeamPage')) },
                  { path: 'equipe/nova', ...page(() => import('@/features/team/pages/NewStaffPage')) },
                  { path: 'equipe/:userId', ...page(() => import('@/features/team/pages/StaffPage')) },
                  { path: 'cardapio', ...page(() => import('@/features/catalog/pages/ProductsAdminPage')) },
                  {
                    path: 'comunicados',
                    ...page(() => import('@/features/announcements/pages/AnnouncementsPage')),
                  },
                  { path: 'meta', ...page(() => import('@/features/goal/pages/MilestonesAdminPage')) },
                  {
                    path: 'cronograma',
                    ...page(() => import('@/features/schedule/pages/ScheduleAdminPage')),
                  },
                  {
                    path: 'mensagens',
                    ...page(() => import('@/features/whatsapp/pages/TemplatesAdminPage')),
                  },
                  { path: 'atena', ...page(() => import('@/features/assistant/pages/KnowledgeAdminPage')) },
                  { path: 'evento', ...page(() => import('@/features/admin-event/pages/EventSettingsPage')) },
                  {
                    path: 'participantes',
                    ...page(() => import('@/features/admin-customers/pages/CustomersPage')),
                  },
                  {
                    path: 'participantes/novo-por-area',
                    ...page(() => import('@/features/admin-customers/pages/NewAreaParticipantPage')),
                  },
                  {
                    path: 'participantes/:customerId',
                    ...page(() => import('@/features/admin-customers/pages/CustomerDetailPage')),
                  },
                  { path: 'ingressos', ...page(() => import('@/features/admin-tickets/pages/TicketsPage')) },
                  {
                    path: 'ingressos/:ticketId',
                    ...page(() => import('@/features/admin-tickets/pages/TicketDetailPage')),
                  },
                  { path: 'importacoes', ...page(() => import('@/features/admin-imports/pages/ImportsPage')) },
                  {
                    path: 'importacoes/nova',
                    ...page(() => import('@/features/admin-imports/pages/NewImportPage')),
                  },
                  {
                    path: 'importacoes/:importId',
                    ...page(() => import('@/features/admin-imports/pages/ImportDetailPage')),
                  },
                  {
                    path: 'credenciamentos',
                    ...page(() => import('@/features/admin-validations/pages/ValidationsPage')),
                  },
                  {
                    path: 'etiquetas',
                    ...page(() => import('@/features/admin-badge-labels/pages/BadgeLabelsPage')),
                  },
                  { path: 'auditoria', ...page(() => import('@/features/admin-audit/pages/AuditPage')) },
                ],
              },
            ],
          },
        ],
      },

      // ── desenvolvimento ──
      ...(import.meta.env.DEV
        ? [
            {
              path: 'dev/design-system',
              ...page(() => import('@/design-system/showcase/Showcase')),
            } satisfies RouteObject,
          ]
        : []),

      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
