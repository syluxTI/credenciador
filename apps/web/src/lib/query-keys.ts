import type { QueryParams } from './api';

/**
 * Fábrica de chaves do TanStack Query, por domínio. Invalidar `xxx.all` derruba tudo do domínio.
 *
 * CONVENÇÃO DO TEMPO REAL (lib/use-sse.tsx, SSE_INVALIDATIONS): o 1º elemento da chave é o domínio. As fatias
 * devem usar como raiz das próprias chaves: 'participants', 'orders', 'my-sales', 'payments', 'approvals', 'ranking',
 * 'goal', 'notices', 'reports', 'checkin', 'door'. Eventos do SSE invalidam esses domínios automaticamente.
 */
export const queryKeys = {
  session: () => ['session'] as const,
  publicConfig: () => ['public-config'] as const,
  events: {
    all: ['events'] as const,
    current: () => ['events', 'current'] as const,
    categories: (eventId: string) => ['events', eventId, 'categories'] as const,
  },
  profile: {
    all: ['profile'] as const,
    me: () => ['profile', 'me'] as const,
    sessions: () => ['profile', 'sessions'] as const,
  },
  /** Legado (porta antiga): a fatia CHECKIN troca por `checkin`/`door`. */
  dashboard: {
    all: ['dashboard'] as const,
    summary: (params?: QueryParams) => ['dashboard', 'summary', params ?? {}] as const,
  },
  users: {
    all: ['users'] as const,
    list: (params?: QueryParams) => ['users', 'list', params ?? {}] as const,
    detail: (id: string) => ['users', 'detail', id] as const,
  },
  customers: {
    all: ['customers'] as const,
    list: (params?: QueryParams) => ['customers', 'list', params ?? {}] as const,
    detail: (id: string) => ['customers', 'detail', id] as const,
  },
  tickets: {
    all: ['tickets'] as const,
    list: (params?: QueryParams) => ['tickets', 'list', params ?? {}] as const,
    detail: (id: string) => ['tickets', 'detail', id] as const,
  },
  imports: {
    all: ['imports'] as const,
    list: (params?: QueryParams) => ['imports', 'list', params ?? {}] as const,
    detail: (id: string) => ['imports', 'detail', id] as const,
  },
  validations: {
    all: ['validations'] as const,
    list: (params?: QueryParams) => ['validations', 'list', params ?? {}] as const,
    mine: (params?: QueryParams) => ['validations', 'mine', params ?? {}] as const,
  },
  audit: {
    all: ['audit'] as const,
    list: (params?: QueryParams) => ['audit', 'list', params ?? {}] as const,
  },
} as const;
