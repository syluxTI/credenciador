import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CliContext } from '../../src/cli/context.js';
import { buildTestDataContext } from '../../src/cli/lib/test-data/context.js';
import { removeTestData } from '../../src/cli/lib/test-data/remove.js';
import { FLOW_TICKET_PREFIX, seedFlowTestData } from '../../src/cli/lib/test-data/seed-flow.js';
import { createTestDatabase, type TestDatabase } from '../helpers/index.js';

const PASSWORD = 'senha-de-teste-fluxo-123';

describe('CLI: test-data seed-flow (1 conta por função + clientes pendentes)', () => {
  let database: TestDatabase;
  let ctx: CliContext;

  beforeAll(async () => {
    database = await createTestDatabase();
    ctx = buildTestDataContext(
      { DATABASE_URL: database.url, QR_TOKEN_SECRET: 'segredo-do-qr-para-teste-0123456789abcdef', NODE_ENV: 'test' },
      { needsQrSecret: true },
    );
    await ctx.prisma.$connect();
    const event = await ctx.prisma.event.create({
      data: {
        slug: 'evento-fluxo',
        name: 'Evento Fluxo',
        isDefault: true,
        status: 'ACTIVE',
        days: [new Date('2026-11-20T00:00:00Z'), new Date('2026-11-21T00:00:00Z')],
        goalWindowStart: new Date('2026-11-20T00:00:00Z'),
        goalWindowEnd: new Date('2026-11-26T00:00:00Z'),
      },
    });
    for (const name of ['VIP', 'Gold', 'Silver']) {
      await ctx.prisma.ticketCategory.create({ data: { eventId: event.id, name, nameKey: name.toLowerCase() } });
    }
  });
  afterAll(async () => {
    await ctx.prisma.$disconnect();
    await database.drop();
  });

  it('valida senha e quantidade', async () => {
    await expect(seedFlowTestData(ctx, 'curta', { customers: 3, dryRun: true })).rejects.toThrow(/TEST_DATA_PASSWORD/);
    await expect(seedFlowTestData(ctx, PASSWORD, { customers: 0, dryRun: true })).rejects.toThrow(/--customers/);
  });

  it('simula sem gravar, cria uma conta por função e clientes pendentes, reativa conta existente e o remove apaga', async () => {
    const dry = await seedFlowTestData(ctx, PASSWORD, { customers: 4, dryRun: true });
    expect(dry.staff).toHaveLength(5);
    expect(dry.customers).toHaveLength(4);
    expect(await ctx.prisma.user.count()).toBe(0);
    expect(await ctx.prisma.ticket.count()).toBe(0);

    // Conta de teste antiga bloqueada e com WhatsApp: volta ativa, sem WhatsApp e com a senha nova.
    await ctx.prisma.user.create({
      data: {
        name: 'Teste Admin',
        displayName: 'Teste',
        email: 'admin@teste.mirante.local',
        roles: ['ADMIN'],
        status: 'BLOCKED',
        blockedAt: new Date(),
        whatsapp: '5511999990001',
      },
    });

    const first = await seedFlowTestData(ctx, PASSWORD, { customers: 4, dryRun: false });
    expect(first.staff.filter((s) => s.existed).map((s) => s.email)).toEqual(['admin@teste.mirante.local']);
    const users = await ctx.prisma.user.findMany({ orderBy: { email: 'asc' } });
    expect(users.map((u) => [u.email, u.roles, u.status, u.whatsapp])).toEqual([
      ['admin@teste.mirante.local', ['ADMIN'], 'ACTIVE', null],
      ['caixa@teste.mirante.local', ['CASHIER'], 'ACTIVE', null],
      ['credenciador1@teste.mirante.local', ['CREDENTIALER'], 'ACTIVE', null],
      ['lider@teste.mirante.local', ['LEADER'], 'ACTIVE', null],
      ['vendedor1@teste.mirante.local', ['SELLER'], 'ACTIVE', null],
    ]);
    const leader = users.find((u) => u.roles.includes('LEADER'));
    expect(users.find((u) => u.roles.includes('SELLER'))?.leaderId).toBe(leader?.id);
    for (const user of users) expect(await ctx.passwords.verify(user.passwordHash ?? '', PASSWORD)).toBe(true);

    const tickets = await ctx.prisma.ticket.findMany({ include: { customer: true, category: true } });
    expect(tickets).toHaveLength(4);
    for (const ticket of tickets) {
      expect(ticket.externalTicketId?.startsWith(FLOW_TICKET_PREFIX)).toBe(true);
      expect(ticket.status).toBe('PENDING');
      expect(ticket.digitalIssuedAt).not.toBeNull();
      expect(ticket.customer.name?.startsWith('Teste ')).toBe(true);
      expect(ticket.category).not.toBeNull();
    }

    const again = await seedFlowTestData(ctx, PASSWORD, { customers: 4, dryRun: false });
    expect(again).toMatchObject({ customers: [], customersExisting: 4, existingNotPending: 0 });
    expect(await ctx.prisma.user.count()).toBe(5);

    const removed = await removeTestData(ctx, { dryRun: false });
    expect(removed).toMatchObject({ users: 5, customers: 4, tickets: 4 });
    expect(await ctx.prisma.user.count()).toBe(0);
  });
});
