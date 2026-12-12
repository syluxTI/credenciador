/* eslint-disable @typescript-eslint/no-unsafe-member-access -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { hasAnyRole, ROLES, type Role } from '@credenciador/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from './helpers/index.js';
import { describeRoute, listRoutes, type RegisteredRoute } from './helpers/routes.js';

/**
 * COBERTURA RBAC: percorre TODAS as rotas registradas no app (inclusive as dos módulos que os demais agentes
 * ainda vão implementar) e falha se alguma violar as regras da arquitetura (docs/01 §4, docs/04 §1).
 * Nenhuma edição é necessária ao criar rotas novas: este teste as descobre sozinho.
 */

/** Única lista de rotas que podem ser públicas. Incluir uma rota aqui é uma decisão de segurança. */
const PUBLIC_ROUTE_ALLOWLIST = new Set([
  'GET /api/v1/health',
  'GET /api/v1/health/live',
  'GET /api/v1/public/config',
  'GET /api/v1/product-logos/:fileId',
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/invite/inspect',
  'POST /api/v1/auth/invite/accept',
  // Formulário de fechamento do pedido (F9): a única tela do cliente (token no corpo; limite por IP e token).
  'POST /api/v1/public/order-form/inspect',
  'POST /api/v1/public/order-form/lookup',
  'POST /api/v1/public/order-form/submit',
]);

const UUID = '00000000-0000-7000-8000-000000000000';
const concretePath = (route: RegisteredRoute): string => route.path.replace(/:[A-Za-z]+/g, UUID);

describe('cobertura RBAC de todas as rotas', () => {
  let ctx: TestApp;
  let routes: RegisteredRoute[];
  const clients = new Map<Role, TestClient>();

  beforeAll(async () => {
    ctx = await createTestApp();
    routes = listRoutes(ctx);
    await createEvent(ctx);
    for (const role of ROLES) {
      const person = await createStaffUser(ctx, role);
      clients.set(role, await loginAs(ctx, { identifier: person.user.email, password: person.password }));
    }
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('descobre as rotas da fundação (o teste não é vazio)', () => {
    const found = new Set(routes.map(describeRoute));
    for (const expected of [
      'GET /api/v1/health',
      'POST /api/v1/auth/login',
      'POST /api/v1/auth/logout',
      'GET /api/v1/auth/session',
      'GET /api/v1/public/config',
      'GET /api/v1/events/current',
      'GET /api/v1/events',
      'PATCH /api/v1/events/:id',
      'GET /api/v1/events/:id/categories',
      'GET /api/v1/audit-logs',
      'POST /api/v1/auth/invite/inspect',
      'POST /api/v1/auth/invite/accept',
      'PUT /api/v1/profile/photo',
      'PATCH /api/v1/profile/preferences',
      'GET /api/v1/files/:id',
      'POST /api/v1/files',
      'GET /api/v1/stream',
      'GET /api/v1/push/config',
      'GET /api/v1/users/leaders',
      'POST /api/v1/users/:id/block',
    ]) {
      expect(found, expected).toContain(expected);
    }
  });

  it('toda rota NÃO pública declara @Roles(...) não vazio', () => {
    const missing = routes.filter((route) => !route.isPublic && route.roles.length === 0).map(describeRoute);
    expect(missing, `rotas sem @Roles: ${missing.join(', ')}`).toEqual([]);
  });

  it('@Roles só aceita perfis válidos', () => {
    const invalid = routes
      .filter((route) => route.roles.some((role) => !ROLES.includes(role)))
      .map(describeRoute);
    expect(invalid).toEqual([]);
  });

  it('só as rotas da lista de permissão são públicas', () => {
    const unexpected = routes
      .filter((route) => route.isPublic && !PUBLIC_ROUTE_ALLOWLIST.has(describeRoute(route)))
      .map(describeRoute);
    expect(unexpected, `rotas públicas fora da lista: ${unexpected.join(', ')}`).toEqual([]);
  });

  it('rota pública não declara @Roles (seria enganoso)', () => {
    expect(routes.filter((route) => route.isPublic && route.roles.length > 0).map(describeRoute)).toEqual([]);
  });

  it('toda rota com corpo de resposta passa por schema de saída (@ZodResponse); exceções: 204 e @RawResponse()', () => {
    const missing = routes
      .filter((route) => route.httpCode !== 204 && !route.rawResponse && !route.hasResponseSchema)
      .map(describeRoute);
    expect(missing, `rotas sem schema de saída: ${missing.join(', ')}`).toEqual([]);
  });

  it('os grupos de perfis são usados nas rotas (nenhuma rota exige perfil fora do enum)', () => {
    const unknown = routes.filter((route) => route.roles.some((role) => !(ROLES as readonly string[]).includes(role)));
    expect(unknown.map(describeRoute)).toEqual([]);
  });

  it('pessoa com VÁRIOS perfis passa por qualquer um deles e não ganha os que não tem', async () => {
    const combined = await createStaffUser(ctx, ['SELLER', 'CREDENTIALER']);
    const client = await loginAs(ctx, { identifier: combined.user.email, password: combined.password });
    // CHECKIN = CREDENTIALER | ADMIN: a pessoa entra pelo perfil CREDENTIALER.
    expect((await client.get('/validations')).status).toBe(200);
    // CLIENT_DESK inclui SELLER: aceito (a rota de upload valida o corpo depois da autorização).
    expect((await client.post('/files')).status).not.toBe(403);
    // ADMIN: negado.
    expect((await client.get('/users')).status).toBe(403);
    expect((await client.get('/events')).status).toBe(403);
  });

  it('rota com @AllowPasswordChangeRequired é só de sessão/troca de senha', () => {
    const allowed = routes.filter((route) => route.allowPasswordChange).map(describeRoute);
    const ok = /\/auth\/(session|logout)$|\/profile\/change-password$/;
    expect(allowed.filter((entry) => !ok.test(entry))).toEqual([]);
  });

  it('não há rotas duplicadas', () => {
    const all = routes.map(describeRoute);
    expect(new Set(all).size).toBe(all.length);
  });

  it('rotas estáticas vêm antes das dinâmicas do mesmo recurso (ex.: /users/leaders antes de /users/:id)', () => {
    routes.forEach((route, index) => {
      if (route.method !== 'GET' || route.path.includes(':')) return;
      const shadowing = routes.findIndex(
        (other, otherIndex) =>
          otherIndex < index &&
          other.method === route.method &&
          other.path.split('/').length === route.path.split('/').length &&
          other.path
            .split('/')
            .every((segment, i) => segment.startsWith(':') || segment === route.path.split('/')[i]) &&
          other.path.includes(':'),
      );
      expect(shadowing, `${describeRoute(route)} é ofuscada por uma rota dinâmica registrada antes`).toBe(-1);
    });
  });

  it('varredura em tempo de execução: anônimo -> 401; perfil não autorizado -> 403; nunca 5xx nesses casos', async () => {
    const failures: string[] = [];
    for (const route of routes.filter((candidate) => !candidate.isPublic)) {
      const method = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
      const url = concretePath(route);

      const anon = await request(ctx.server)[method](url);
      if (anon.status !== 401 && anon.status !== 403)
        failures.push(`${describeRoute(route)} anônimo -> ${anon.status}`);
      if (anon.status === 403 && anon.body.code !== 'CSRF_INVALID')
        failures.push(`${describeRoute(route)} anônimo 403 sem CSRF_INVALID`);

      for (const role of ROLES.filter((candidate) => !hasAnyRole([candidate], route.roles))) {
        const client = clients.get(role) as TestClient;
        const res = await client[method](url);
        if (res.status !== 403 || res.body.code !== 'FORBIDDEN') {
          failures.push(`${describeRoute(route)} como ${role} -> ${res.status} ${String(res.body.code)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
