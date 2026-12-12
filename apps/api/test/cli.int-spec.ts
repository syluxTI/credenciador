import { isValidCnpj, isValidCpf } from '@credenciador/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCliContext, type CliContext } from '../src/cli/context.js';
import { runBootstrap } from '../src/cli/lib/bootstrap.js';
import { runRetention } from '../src/cli/lib/retention.js';
import { runSeedDemo } from '../src/cli/lib/seed-demo.js';
import { loadEnv } from '../src/config/env.js';
import {
  createTestDatabase,
  createStaffUser,
  createEvent,
  createTicket,
  loginAs,
  createTestApp,
  type TestApp,
  type TestDatabase,
} from './helpers/index.js';

const BASE = {
  APP_ENV: 'local',
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  EVENT_NAME: 'Festival da Fundação',
  EVENT_SLUG: 'festival-fundacao',
  ADMIN_EMAIL: 'Admin.Inicial@exemplo.test',
  ADMIN_NAME: 'Admin Inicial',
  ADMIN_INITIAL_PASSWORD: 'Zebra-Cavalo-Forte-77',
};

describe('CLI: bootstrap', () => {
  let database: TestDatabase;
  let ctx: CliContext;
  beforeAll(async () => {
    database = await createTestDatabase();
    ctx = createCliContext(loadEnv({ ...BASE, DATABASE_URL: database.url }));
    await ctx.prisma.$connect();
  });
  afterAll(async () => {
    await ctx.prisma.$disconnect();
    await database.drop();
  });

  it('cria o evento padrão e o admin (troca de senha obrigatória) e é idempotente', async () => {
    expect(await runBootstrap(ctx)).toEqual({ event: 'created', admin: 'created', templates: 8 });
    const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
    expect(event).toMatchObject({
      name: 'Festival da Fundação',
      slug: 'festival-fundacao',
      timezone: 'America/Sao_Paulo',
      status: 'ACTIVE',
    });
    const admin = await ctx.prisma.user.findFirstOrThrow({ where: { roles: { has: 'ADMIN' } } });
    expect(admin).toMatchObject({
      email: 'admin.inicial@exemplo.test',
      name: 'Admin Inicial',
      displayName: 'Admin I.',
      roles: ['ADMIN'],
      mustChangePassword: true,
      status: 'ACTIVE',
      cpf: null,
      whatsapp: null,
    });
    expect(await ctx.passwords.verify(admin.passwordHash as string, BASE.ADMIN_INITIAL_PASSWORD)).toBe(true);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'user.created', entityId: admin.id } })).toBe(
      1,
    );

    expect(await runBootstrap(ctx)).toEqual({ event: 'existing', admin: 'existing', templates: 0 });
    expect(await ctx.prisma.event.count()).toBe(1);
    expect(await ctx.prisma.user.count({ where: { roles: { has: 'ADMIN' } } })).toBe(1);
  });

  it('cria os 8 modelos de WhatsApp do doc 09 (Proposta e Escassez travados) e nunca sobrescreve os editados', async () => {
    const templates = await ctx.prisma.messageTemplate.findMany({ orderBy: { sortOrder: 'asc' } });
    expect(templates.map((t) => t.name)).toEqual([
      'Apresentação',
      'Proposta',
      'Link do formulário',
      'Lembrete do formulário',
      'Lembrete do caixa',
      'Escassez',
      'Pagamento confirmado',
      'Retomada pós-evento',
    ]);
    expect(templates.filter((t) => t.isLocked).map((t) => t.name)).toEqual(['Proposta', 'Escassez']);
    expect(templates[0]?.suggestion).toBe('NO_ORDER');
    expect(templates[2]?.body).toContain('{link_formulario}');
    await ctx.prisma.messageTemplate.update({ where: { id: templates[0]?.id as string }, data: { body: 'Editado pelo admin' } });
    await runBootstrap(ctx);
    expect((await ctx.prisma.messageTemplate.findFirstOrThrow({ where: { name: 'Apresentação' } })).body).toBe('Editado pelo admin');
  });

  it('o admin aceita CPF e WhatsApp opcionais (e o e-mail continua valendo)', async () => {
    const db = await createTestDatabase();
    const withIds = createCliContext(
      loadEnv({ ...BASE, ADMIN_CPF: '529.982.247-25', ADMIN_WHATSAPP: '(61) 99812-3344', DATABASE_URL: db.url }),
    );
    await withIds.prisma.$connect();
    try {
      await runBootstrap(withIds);
      const admin = await withIds.prisma.user.findFirstOrThrow({ where: { roles: { has: 'ADMIN' } } });
      expect(admin).toMatchObject({ cpf: '52998224725', whatsapp: '5561998123344' });
    } finally {
      await withIds.prisma.$disconnect();
      await db.drop();
    }
    const badCpf = await createTestDatabase();
    const bad = createCliContext(loadEnv({ ...BASE, ADMIN_CPF: '11111111111', DATABASE_URL: badCpf.url }));
    await bad.prisma.$connect();
    try {
      await expect(runBootstrap(bad)).rejects.toThrow(/ADMIN_CPF inválido/);
    } finally {
      await bad.prisma.$disconnect();
      await badCpf.drop();
    }
  });

  it('nunca sobrescreve: nome/senha existentes permanecem mesmo com variáveis diferentes', async () => {
    const other = createCliContext(
      loadEnv({
        ...BASE,
        EVENT_NAME: 'Outro Nome',
        ADMIN_INITIAL_PASSWORD: 'Outra-Senha-Forte-88-x',
        DATABASE_URL: database.url,
      }),
    );
    await other.prisma.$connect();
    try {
      await runBootstrap(other);
      expect((await other.prisma.event.findFirstOrThrow({ where: { isDefault: true } })).name).toBe(
        'Festival da Fundação',
      );
      const admin = await other.prisma.user.findFirstOrThrow({ where: { roles: { has: 'ADMIN' } } });
      expect(await other.passwords.verify(admin.passwordHash as string, BASE.ADMIN_INITIAL_PASSWORD)).toBe(true);
    } finally {
      await other.prisma.$disconnect();
    }
  });

  it('o admin criado consegue entrar e é obrigado a trocar a senha', async () => {
    const app = await createTestApp();
    try {
      const boot = createCliContext(loadEnv({ ...BASE, DATABASE_URL: app.database.url }));
      await boot.prisma.$connect();
      await runBootstrap(boot);
      await boot.prisma.$disconnect();
      const client = await loginAs(app, {
        identifier: 'admin.inicial@exemplo.test',
        password: BASE.ADMIN_INITIAL_PASSWORD,
      });
      expect(client.session.user.mustChangePassword).toBe(true);
      await client.get('/events/current').expect(403);
    } finally {
      await app.close();
    }
  });

  it('recusa senha inicial fraca e e-mail de equipe já usado', async () => {
    const db = await createTestDatabase();
    const weak = createCliContext(
      loadEnv({ ...BASE, ADMIN_INITIAL_PASSWORD: 'senha123', DATABASE_URL: db.url }),
    );
    await weak.prisma.$connect();
    try {
      await expect(runBootstrap(weak)).rejects.toMatchObject({ code: 'WEAK_PASSWORD' });
      const hash = await weak.passwords.hash('Outra-Senha-Qualquer-12');
      await weak.prisma.user.create({
        data: { roles: ['CREDENTIALER'], name: 'Cred', displayName: 'Cred', email: 'admin.inicial@exemplo.test', passwordHash: hash },
      });
      const strong = createCliContext(loadEnv({ ...BASE, DATABASE_URL: db.url }));
      await strong.prisma.$connect();
      await expect(runBootstrap(strong)).rejects.toThrow(/Já existe uma pessoa/);
      await strong.prisma.$disconnect();
    } finally {
      await weak.prisma.$disconnect();
      await db.drop();
    }
  });

  it('local sem variáveis pula com aviso; produção sem variáveis falha com erro claro', async () => {
    const db = await createTestDatabase();
    const bare = { APP_ENV: 'local', NODE_ENV: 'test', LOG_LEVEL: 'silent', DATABASE_URL: db.url };
    const local = createCliContext(loadEnv(bare));
    await local.prisma.$connect();
    try {
      expect(await runBootstrap(local)).toMatchObject({ event: 'existing', admin: 'skipped' });
      const prod = createCliContext(
        loadEnv({
          ...bare,
          APP_ENV: 'production',
          APP_SECRET: 'a'.repeat(40),
          QR_TOKEN_SECRET: 'b'.repeat(40),
          COOKIE_SECURE: 'true',
          APP_URL: 'https://credenciador.exemplo.com.br',
        }),
      );
      await prod.prisma.$connect();
      await expect(runBootstrap(prod)).rejects.toThrow(/EVENT_NAME/);
      await prod.prisma.$disconnect();
    } finally {
      await local.prisma.$disconnect();
      await db.drop();
    }
  });
});

describe('CLI: seed-demo', () => {
  let database: TestDatabase;
  let ctx: CliContext;
  beforeAll(async () => {
    database = await createTestDatabase();
    ctx = createCliContext(
      loadEnv({ ...BASE, DATABASE_URL: database.url, SEED_DEMO: 'true', SEED_DEMO_PASSWORD: 'Demo@12345' }),
    );
    await ctx.prisma.$connect();
    await runBootstrap(ctx);
  });
  afterAll(async () => {
    await ctx.prisma.$disconnect();
    await database.drop();
  });

  it('exige SEED_DEMO=true e não roda em produção', async () => {
    const off = createCliContext(loadEnv({ ...BASE, DATABASE_URL: database.url }));
    expect((await runSeedDemo(off)).skipped).toBe(true);
    expect(await ctx.prisma.customer.count()).toBe(0);
  });

  it('gera a demonstração do Mirante (equipe nos 5 perfis, participantes, produtos, marcos e pedidos) e é idempotente', async () => {
    const result = await runSeedDemo(ctx);
    expect(result).toMatchObject({ skipped: false, participants: 48, checkedIn: 18, orders: 11 });
    const { prisma } = ctx;

    // equipe: os 5 perfis, um multiperfil, um convidado sem senha, líder com time
    const team = await prisma.user.findMany();
    for (const role of ['ADMIN', 'LEADER', 'CASHIER', 'SELLER', 'CREDENTIALER'] as const) {
      expect(team.some((u) => u.roles.includes(role)), role).toBe(true);
    }
    expect(team.some((u) => u.roles.length === 2)).toBe(true);
    expect(team.filter((u) => u.status === 'INVITED' && u.passwordHash === null)).toHaveLength(1);
    const leader = team.find((u) => u.roles.includes('LEADER'));
    expect(team.filter((u) => u.leaderId === leader?.id).length).toBeGreaterThanOrEqual(3);

    // participantes VIP/Gold/Silver, cortesias, empresa e CNPJ da empresa válido
    const categories = (await prisma.ticketCategory.findMany()).map((c) => c.name).sort();
    expect(categories).toEqual(['Gold', 'Silver', 'VIP']);
    const customers = await prisma.customer.findMany();
    expect(customers).toHaveLength(48);
    for (const c of customers) {
      expect(isValidCpf(c.document)).toBe(true);
      expect(c.companyDocument && isValidCnpj(c.companyDocument)).toBe(true);
      expect(c.company).toBeTruthy();
    }
    const tickets = await prisma.ticket.findMany();
    expect(tickets.filter((t) => t.origin === 'COURTESY').length).toBeGreaterThanOrEqual(4);
    expect(tickets.every((t) => t.digitalIssuedAt !== null)).toBe(true);

    // check-ins de hoje (ativos): uma linha APPROVED por ingresso por dia
    const approved = await prisma.ticketValidation.findMany({ where: { outcome: 'APPROVED' } });
    expect(approved).toHaveLength(18);
    expect(new Set(approved.map((v) => v.eventDay.toISOString().slice(0, 10))).size).toBe(1);

    // produtos fictícios sem logo e marcos fictícios
    const products = await prisma.product.findMany({ orderBy: { sortOrder: 'asc' } });
    expect(products.map((p) => p.name)).toEqual(['Demonstração Alfa', 'Demonstração Beta', 'Demonstração Gama']);
    expect(products.every((p) => p.logoKey === null)).toBe(true);
    const milestones = await prisma.goalMilestone.findMany();
    expect(milestones).toHaveLength(4);
    expect(milestones.every((m) => m.prize.startsWith('Prêmio de demonstração'))).toBe(true);

    // pedidos em vários status; pagos têm pagamento com comprovante; fechados têm token só por hash
    const orders = await prisma.order.findMany({ include: { payments: true } });
    expect(new Set(orders.map((o) => o.status))).toEqual(
      new Set(['OPEN', 'CLOSED', 'FORM_FILLED', 'PAID', 'CONTRACT_SIGNED', 'CANCELED']),
    );
    for (const order of orders.filter((o) => o.paidAt)) expect(order.payments.length).toBe(1);
    expect(orders.filter((o) => o.status === 'OPEN').every((o) => o.formTokenHash === null)).toBe(true);
    expect(orders.filter((o) => o.status === 'CLOSED').every((o) => o.formTokenHash?.length === 64)).toBe(true);
    // a base de dados da demonstração não carrega valores reais: preços e prêmios são os fictícios acima
    expect(Math.max(...products.map((p) => p.cashPriceCents))).toBeLessThanOrEqual(200_000);

    // segunda execução não duplica nada
    expect((await runSeedDemo(ctx)).skipped).toBe(true);
    expect(await prisma.customer.count()).toBe(48);
    expect(await prisma.order.count()).toBe(11);
  });

  it('pessoas da demonstração entram com SEED_DEMO_PASSWORD por e-mail, CPF ou WhatsApp', async () => {
    const app = await createTestApp();
    try {
      const seedCtx = createCliContext(
        loadEnv({ ...BASE, DATABASE_URL: app.database.url, SEED_DEMO: 'true' }),
      );
      await seedCtx.prisma.$connect();
      await runBootstrap(seedCtx);
      await runSeedDemo(seedCtx);
      const seller = await seedCtx.prisma.user.findFirstOrThrow({
        where: { roles: { has: 'SELLER' }, status: 'ACTIVE' },
      });
      await seedCtx.prisma.$disconnect();
      for (const identifier of [seller.email, seller.cpf, seller.whatsapp] as string[]) {
        const client = await loginAs(app, { identifier, password: 'Demo@12345' });
        expect(client.session.user.roles).toContain('SELLER');
      }
    } finally {
      await app.close();
    }
  });
});

describe('CLI: retention', () => {
  let app: TestApp;
  let ctx: CliContext;
  beforeAll(async () => {
    app = await createTestApp();
    ctx = createCliContext(loadEnv({ ...BASE, DATABASE_URL: app.database.url }));
    await ctx.prisma.$connect();
  });
  afterAll(async () => {
    await ctx.prisma.$disconnect();
    await app.close();
  });

  const days = (n: number): Date => new Date(Date.now() - n * 86_400_000);

  it('remove o que expirou há mais de N dias e preserva o resto (inclusive auditoria recente)', async () => {
    const { user } = await createStaffUser(app, 'ADMIN');
    const old = days(10);
    const recent = days(2);
    const mk = (expiresAt: Date, tag: string) => ({
      userId: user.id,
      tokenHash: tag.padEnd(64, '0'),
      expiresAt,
      idleExpiresAt: expiresAt,
    });
    await app.prisma.session.createMany({
      data: [mk(old, 'a1'), mk(recent, 'a2'), mk(new Date(Date.now() + 3_600_000), 'a3')],
    });
    await app.prisma.rateLimit.createMany({
      data: [
        { key: 'velho', hits: 1, windowStart: old, updatedAt: old },
        { key: 'recente', hits: 1, windowStart: recent, updatedAt: recent },
        {
          key: 'velho-bloqueado',
          hits: 5,
          windowStart: old,
          updatedAt: old,
          blockedUntil: new Date(Date.now() + 60_000),
        },
      ],
    });
    const audit = (occurredAt: Date) =>
      app.prisma.auditLog.create({ data: { action: 'auth.login.success', outcome: 'SUCCESS', occurredAt } });
    await audit(days(400));
    await audit(days(30));

    const result = await runRetention(ctx);
    expect(result).toMatchObject({ sessions: 1, rateLimits: 1, auditLogs: 1, staffInvites: 0 });
    expect(await app.prisma.session.count({ where: { userId: user.id } })).toBe(2);
    expect((await app.prisma.rateLimit.findMany()).map((r) => r.key).sort()).toEqual([
      'recente',
      'velho-bloqueado',
    ]);
    expect(
      await app.prisma.auditLog.count({
        where: { action: 'auth.login.success', occurredAt: { lt: days(365) } },
      }),
    ).toBe(0);
    expect(
      await app.prisma.auditLog.count({ where: { action: 'auth.login.success' } }),
    ).toBeGreaterThanOrEqual(1);
    // por padrão NADA é eliminado do cadastro/ingressos/validações
    expect(result).toMatchObject({ validationsAfterEvent: 0, ticketsAfterEvent: 0, customersAfterEvent: 0 });
  });

  it('linhas de preparo de importações concluídas há mais de 90 dias são apagadas', async () => {
    const { user } = await createStaffUser(app, 'ADMIN');
    const event = await createEvent(app, { isDefault: false });
    const mkImport = (status: 'COMPLETED' | 'VALIDATED', finishedAt: Date | null) =>
      app.prisma.import.create({
        data: {
          eventId: event.id,
          uploadedById: user.id,
          fileName: 'a.csv',
          fileType: 'CSV',
          fileSizeBytes: 10,
          fileSha256: 'c'.repeat(64),
          status,
          finishedAt,
        },
      });
    const done = await mkImport('COMPLETED', days(120));
    const doneRecent = await mkImport('COMPLETED', days(10));
    const pending = await mkImport('VALIDATED', null);
    for (const imp of [done, doneRecent, pending])
      await app.prisma.importRow.create({ data: { importId: imp.id, rowNumber: 2, raw: ['x'] } });
    const result = await runRetention(ctx);
    expect(result.importRows).toBe(1);
    expect(await app.prisma.importRow.count({ where: { importId: done.id } })).toBe(0);
    expect(await app.prisma.importRow.count({ where: { importId: doneRecent.id } })).toBe(1);
    expect(await app.prisma.importRow.count({ where: { importId: pending.id } })).toBe(1);
  });

  it('RETENTION_AFTER_EVENT_DAYS: elimina validações, ingressos e titulares só de eventos encerrados há mais de N dias', async () => {
    const strict = createCliContext(
      loadEnv({ ...BASE, DATABASE_URL: app.database.url, RETENTION_AFTER_EVENT_DAYS: '30' }),
    );
    await strict.prisma.$connect();
    try {
      const { user: operator } = await createStaffUser(app, 'CREDENTIALER');
      const oldEvent = await createEvent(app, { isDefault: false, startsAt: days(60), endsAt: days(59) });
      const liveEvent = await createEvent(app, {
        isDefault: false,
        startsAt: days(1),
        endsAt: new Date(Date.now() + 86_400_000),
      });
      const { ticket: oldTicket, customer: oldCustomer } = await createTicket(app, {
        event: oldEvent,
        status: 'VALIDATED',
      });
      await app.prisma.ticketValidation.create({
        data: {
          ticketId: oldTicket.id,
          eventId: oldEvent.id,
          eventDay: new Date('2026-01-01T00:00:00Z'),
          validatedById: operator.id,
          outcome: 'APPROVED',
          method: 'MANUAL_SEARCH',
        },
      });
      const { customer: sharedCustomer } = await createTicket(app, { event: oldEvent });
      await createTicket(app, { event: liveEvent, customer: sharedCustomer }); // continua com ingresso do evento atual
      const { ticket: liveTicket } = await createTicket(app, { event: liveEvent });

      const result = await runRetention(strict);
      expect(result).toMatchObject({
        validationsAfterEvent: 1,
        ticketsAfterEvent: 2,
        customersAfterEvent: 1,
      });
      expect(await app.prisma.customer.findUnique({ where: { id: oldCustomer.id } })).toBeNull();
      expect(await app.prisma.customer.findUnique({ where: { id: sharedCustomer.id } })).not.toBeNull();
      expect(await app.prisma.ticket.findUnique({ where: { id: liveTicket.id } })).not.toBeNull();
      expect(await app.prisma.ticket.count({ where: { eventId: oldEvent.id } })).toBe(0);
    } finally {
      await strict.prisma.$disconnect();
    }
  });
});
