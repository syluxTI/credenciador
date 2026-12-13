import type { Event, PublicConfig, Role, SessionResponse } from '@credenciador/shared';

export const TEST_EVENT_ID = '11111111-1111-4111-8111-111111111111';

export const publicConfigFixture: PublicConfig = {
  appName: 'HorsePass',
  event: {
    id: TEST_EVENT_ID,
    name: 'Congresso Teste 2026',
    venue: 'Centro de Convenções',
    startsAt: '2026-12-05T12:00:00.000Z',
    endsAt: '2026-12-06T22:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    days: ['2026-12-05', '2026-12-06'],
  },
  supportContact: 'ajuda@example.com',
  apiVersion: '0.1.0-test',
};

export const eventFixture: Event = {
  ...publicConfigFixture.event!,
  slug: 'congresso-teste',
  description: null,
  status: 'ACTIVE',
  isDefault: true,
  externalQrRequiresConfirmation: false,
  goalWindowStart: null,
  goalWindowEnd: null,
  capacity: null,
  expectedAttendance: null,
  cashierLocation: null,
  goalReferenceProductId: null,
  today: { date: '2026-12-05', dayIndex: 0, isLive: true },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const USERS: Record<Role, Omit<SessionResponse['user'], 'roles'>> = {
  ADMIN: {
    id: '22222222-2222-4222-8222-222222222221',
    name: 'Ana Admin',
    displayName: 'Ana A.',
    firstName: 'Ana',
    photoUrl: null,
    mustChangePassword: false,
  },
  LEADER: {
    id: '22222222-2222-4222-8222-222222222224',
    name: 'Lia Líder',
    displayName: 'Lia L.',
    firstName: 'Lia',
    photoUrl: null,
    mustChangePassword: false,
  },
  CASHIER: {
    id: '22222222-2222-4222-8222-222222222225',
    name: 'Cris Caixa',
    displayName: 'Cris C.',
    firstName: 'Cris',
    photoUrl: null,
    mustChangePassword: false,
  },
  SELLER: {
    id: '22222222-2222-4222-8222-222222222223',
    name: 'Vera Vendedora',
    displayName: 'Vera V.',
    firstName: 'Vera',
    photoUrl: null,
    mustChangePassword: false,
  },
  CREDENTIALER: {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Caio Credenciador',
    displayName: 'Caio C.',
    firstName: 'Caio',
    photoUrl: null,
    mustChangePassword: false,
  },
};

/**
 * Sessão de teste para um perfil ou vários (o primeiro define a identidade), com ajustes opcionais
 * (ex.: mustChangePassword).
 */
export function sessionFixture(
  roles: Role | readonly Role[],
  user: Partial<SessionResponse['user']> = {},
): SessionResponse {
  const list = typeof roles === 'string' ? [roles] : [...roles];
  return {
    user: { ...USERS[list[0]!], roles: list, ...user },
    csrfToken: 'csrf-test-token',
    expiresAt: '2026-11-17T12:00:00.000Z',
  };
}
