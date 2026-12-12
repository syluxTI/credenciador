/* eslint-disable @typescript-eslint/no-unsafe-member-access -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { EventsService } from '../src/modules/events/events.service.js';
import { createCliContext } from '../src/cli/context.js';
import { repairCredentials } from '../src/cli/lib/credentials.js';
import { sanitizeLogUrl } from '../src/infra/logger/logger.config.js';
import {
  anonymous,
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
} from './helpers/index.js';

/** Ajustes da revisão do desenho (docs/04 §8) que pertencem à fundação. */
describe('bloqueio de login: identificador+IP, identificador global e IP (§8.8)', () => {
  let ctx: TestApp;
  let auth: AuthService;
  beforeAll(async () => {
    ctx = await createTestApp({
      TRUST_PROXY: '1',
      LOGIN_MAX_FAILURES: '3',
      LOGIN_GLOBAL_MAX_FAILURES: '5',
      LOGIN_IP_MAX_FAILURES: '6',
    });
    auth = ctx.app.get(AuthService);
    await createEvent(ctx);
  });
  afterAll(async () => {
    await ctx.close();
  });

  const attempt = (identifier: string, ip: string, password = 'senha-errada-zz') =>
    anonymous(ctx).post('/auth/login').set('X-Forwarded-For', ip).send({ identifier, password });

  it('o par identificador+IP bloqueia só aquele IP; outro IP continua tentando', async () => {
    const { user, password } = await createStaffUser(ctx, 'CREDENTIALER');
    for (let i = 0; i < 3; i++) await attempt(user.email, '10.0.0.1').expect(401);
    await attempt(user.email, '10.0.0.1', password).expect(429);
    await attempt(user.email, '10.0.0.2').expect(401);
    await attempt(user.email, '10.0.0.2', password).expect(200);
  });

  it('o contador global do identificador bloqueia todos os IPs ao somar as falhas', async () => {
    const { user, password } = await createStaffUser(ctx, 'CREDENTIALER');
    for (let i = 1; i <= 5; i++) await attempt(user.email, `10.1.0.${i}`).expect(401);
    const locked = await attempt(user.email, '10.1.0.99', password).expect(429);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('clearLoginLocks libera o usuário em todos os IPs', async () => {
    const { user, password } = await createStaffUser(ctx, 'CREDENTIALER');
    for (let i = 1; i <= 5; i++) await attempt(user.email, `10.2.0.${i}`).expect(401);
    await attempt(user.email, '10.2.0.99', password).expect(429);
    expect(await auth.clearLoginLocks(user.id)).toBeGreaterThan(0);
    await attempt(user.email, '10.2.0.99', password).expect(200);
    expect(await auth.clearLoginLocks('00000000-0000-7000-8000-000000000000')).toBe(0);
  });

  it('o contador por IP só conta falhas e bloqueia o IP para qualquer identificador', async () => {
    const ip = '10.3.0.1';
    for (let i = 0; i < 6; i++) await attempt(`ninguem${i}@exemplo.test`, ip).expect(401);
    const { user, password } = await createStaffUser(ctx, 'ADMIN');
    await attempt(user.email, ip, password).expect(429);
    // sucessos de outro IP não contam como falha
    await attempt(user.email, '10.3.0.2', password).expect(200);
    await attempt(user.email, '10.3.0.2', password).expect(200);
  });

  it('chaves dos contadores não guardam identificador nem IP em claro', async () => {
    const keys = (await ctx.prisma.rateLimit.findMany()).map((row) => row.key).join(' ');
    expect(keys).toMatch(/^login:/);
    expect(keys).not.toMatch(/@|10\.\d+\.\d+\.\d+/);
  });
});

describe('sessões: prazos por perfil e fim do evento (§8.8)', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('equipe: 12 h de inatividade e 72 h absolutas por padrão', async () => {
    const { user, password } = await createStaffUser(ctx, 'CREDENTIALER');
    await loginAs(ctx, { identifier: user.email, password });
    const s = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
    expect(Math.round((s.idleExpiresAt.getTime() - s.createdAt.getTime()) / 3_600_000)).toBe(12);
    expect(Math.round((s.expiresAt.getTime() - s.createdAt.getTime()) / 3_600_000)).toBe(72);
  });
});

describe('EventsService: evento ativo e evento padrão (§8.5/§8.10)', () => {
  let ctx: TestApp;
  let events: EventsService;
  beforeAll(async () => {
    ctx = await createTestApp();
    events = ctx.app.get(EventsService);
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('requireActive aceita ACTIVE e recusa rascunho/arquivado com EVENT_NOT_ACTIVE (409)', async () => {
    const active = await createEvent(ctx, { isDefault: true, status: 'ACTIVE' });
    const draft = await createEvent(ctx, { isDefault: false, status: 'DRAFT' });
    const archived = await createEvent(ctx, { isDefault: false, status: 'ARCHIVED' });
    expect((await events.requireActive(active.id)).id).toBe(active.id);
    expect((await events.requireActive()).id).toBe(active.id);
    for (const event of [draft, archived]) {
      await expect(events.requireActive(event.id)).rejects.toMatchObject({
        code: 'EVENT_NOT_ACTIVE',
        status: 409,
      });
    }
  });

  it('PATCH /events/:id: o evento padrão não pode ser arquivado nem voltar a rascunho', async () => {
    const { user, password } = await createStaffUser(ctx, 'ADMIN');
    const admin = await loginAs(ctx, { identifier: user.email, password });
    const standard = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
    for (const status of ['ARCHIVED', 'DRAFT']) {
      const res = await admin.patch(`/events/${standard.id}`).send({ status }).expect(409);
      expect(res.body.code).toBe('CONFLICT');
    }
    await admin.patch(`/events/${standard.id}`).send({ status: 'ACTIVE', name: 'Renomeado' }).expect(200);
    // evento que não é o padrão pode ser arquivado
    const other = await createEvent(ctx, { isDefault: false });
    await admin.patch(`/events/${other.id}`).send({ status: 'ARCHIVED' }).expect(200);
  });
});

describe('credencial nasce com o ingresso (§8.1)', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('issueForNewTicket emite na mesma transação e o hash do código curto é o HMAC', async () => {
    const event = await createEvent(ctx, { isDefault: true });
    const customer = await createCustomer(ctx);
    const id = await ctx.prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.create({
        data: { eventId: event.id, customerId: customer.id, source: 'SPREADSHEET' },
      });
      await ctx.tickets.issueForNewTicket(tx, ticket.id);
      return ticket.id;
    });
    const ticket = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id } });
    expect(ticket.digitalIssuedAt).not.toBeNull();
    const shown = ctx.tickets.present(ticket);
    expect(ctx.tickets.hashShortCode(shown?.shortCode ?? '')).toBe(ticket.shortCodeHash);
    // idempotente: chamar de novo não troca a credencial
    await ctx.prisma.$transaction((tx) => ctx.tickets.issueForNewTicket(tx, id));
    const again = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id } });
    expect(again.tokenHash).toBe(ticket.tokenHash);
  });
});

describe('reparo de credenciais (CLI)', () => {
  it('emite o que falta e regrava o hash do código curto sem mudar o código exibido', async () => {
    const ctx = await createTestApp();
    try {
      const { ticket: legacy, credential } = await (async () => {
        const { createTicket } = await import('./helpers/index.js');
        return createTicket(ctx, { digital: true });
      })();
      const { createTicket } = await import('./helpers/index.js');
      const { ticket: bare } = await createTicket(ctx);
      await ctx.prisma.ticket.update({ where: { id: legacy.id }, data: { shortCodeHash: 'a'.repeat(64) } });
      const cli = createCliContext(ctx.config.env);
      await cli.prisma.$connect();
      try {
        const result = await repairCredentials(cli);
        expect(result).toEqual({ issued: 1, rehashed: 1 });
      } finally {
        await cli.prisma.$disconnect();
      }
      const fixed = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: legacy.id } });
      expect(ctx.tickets.present(fixed)?.shortCode).toBe(credential?.shortCode);
      expect(fixed.shortCodeHash).toBe(ctx.tickets.hashShortCode(credential?.shortCode ?? ''));
      expect((await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: bare.id } })).digitalIssuedAt).not.toBeNull();
    } finally {
      await ctx.close();
    }
  });
});

describe('logger: sem query string de busca (§8.8)', () => {
  it('sanitizeLogUrl remove q/search e fragmento', () => {
    expect(sanitizeLogUrl('/api/v1/door/search?q=Maria%20Silva&limit=5')).toBe('/api/v1/door/search');
    expect(sanitizeLogUrl('/api/v1/customers?search=52998224725#x')).toBe('/api/v1/customers');
    expect(sanitizeLogUrl('/api/v1/events')).toBe('/api/v1/events');
    expect(sanitizeLogUrl(undefined)).toBeUndefined();
  });
});
