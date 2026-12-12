import type { Role, SessionResponse } from '@credenciador/shared';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { MotionRoot } from '@/design-system';
import { createQueryClient } from '@/app/query-client';
import { appRoutes } from '@/app/routes';
import { setSession } from '@/features/auth/session';
import { sessionFixture } from './fixtures';

export interface RenderOptions {
  /** Rota inicial (padrão "/"). */
  route?: string;
  /**
   * Sessão simulada: um perfil, uma lista de perfis (multi-perfil), uma sessão completa, ou null (sem sessão).
   * Fica no cache; para cenários de API use também `server.use(...)`.
   */
  session?: Role | readonly Role[] | SessionResponse | null;
  queryClient?: QueryClient;
}

export interface RenderedApp extends RenderResult {
  queryClient: QueryClient;
  router: ReturnType<typeof createMemoryRouter>;
}

function makeClient(options: RenderOptions): QueryClient {
  const client =
    options.queryClient ??
    (() => {
      const created = createQueryClient();
      // testes: sem repetição nem coleta de lixo agressiva
      created.setDefaultOptions({
        queries: { retry: false, gcTime: Infinity, staleTime: 30_000 },
        mutations: { retry: false },
      });
      return created;
    })();
  if (options.session !== undefined) {
    setSession(
      client,
      typeof options.session === 'string' || Array.isArray(options.session)
        ? sessionFixture(options.session as Role | readonly Role[])
        : (options.session as SessionResponse | null),
    );
  }
  return client;
}

function mount(routes: RouteObject[], options: RenderOptions): RenderedApp {
  const queryClient = makeClient(options);
  const router = createMemoryRouter(routes, { initialEntries: [options.route ?? '/'] });
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MotionRoot>
        <RouterProvider router={router} />
      </MotionRoot>
    </QueryClientProvider>,
  );
  return { ...result, queryClient, router };
}

/** Renderiza UM elemento com QueryClient novo, roteador em memória e sessão simulada (rota "*"). */
export function renderWithProviders(ui: ReactElement, options: RenderOptions = {}): RenderedApp {
  return mount([{ path: '*', element: ui }], options);
}

/** Renderiza o APP COMPLETO (rotas reais, guardas e layouts) numa rota inicial, com sessão simulada. */
export function renderApp(options: RenderOptions = {}): RenderedApp {
  return mount(appRoutes, options);
}
