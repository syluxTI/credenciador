import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CliContext } from '../../src/cli/context.js';
import { buildTestDataContext } from '../../src/cli/lib/test-data/context.js';
import { removeTestData } from '../../src/cli/lib/test-data/remove.js';
import { seedTestCustomer, TEST_CUSTOMER_TICKET_CODE } from '../../src/cli/lib/test-data/seed-customer.js';
import { createTestDatabase, type TestDatabase } from '../helpers/index.js';

describe('CLI: test-data seed-customer (1 cliente de teste)', () => {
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
        slug: 'evento-cliente',
        name: 'Evento Cliente',
        isDefault: true,
        status: 'ACTIVE',
        days: [new Date('2026-11-20T00:00:00Z'), new Date('2026-11-21T00:00:00Z')],
        goalWindowStart: new Date('2026-11-20T00:00:00Z'),
        goalWindowEnd: new Date('2026-11-26T00:00:00Z'),
      },
    });
    await ctx.prisma.ticketCategory.create({ data: { eventId: event.id, name: 'Gold', nameKey: 'gold' } });
  });
  afterAll(async () => {
    await ctx.prisma.$disconnect();
    await database.drop();
  });

  it('cria um cliente marcado como teste com ingresso Gold e QR; rodar de novo não duplica; o remove apaga', async () => {
    const first = await seedTestCustomer(ctx);
    expect(first).toMatchObject({ created: true, ticketCode: TEST_CUSTOMER_TICKET_CODE, category: 'Gold' });
    const ticket = await ctx.prisma.ticket.findFirstOrThrow({
      where: { externalTicketId: TEST_CUSTOMER_TICKET_CODE },
      include: { customer: true },
    });
    expect(ticket.customer.name?.startsWith('Teste ')).toBe(true);
    expect(ticket.customer.email).toMatch(/@teste\.mirante\.local$/);
    expect(ticket.status).toBe('PENDING');
    expect(ticket.digitalIssuedAt).not.toBeNull();

    const again = await seedTestCustomer(ctx);
    expect(again.created).toBe(false);
    expect(await ctx.prisma.customer.count()).toBe(1);

    const removed = await removeTestData(ctx, { dryRun: false });
    expect(removed.customers).toBe(1);
    expect(removed.tickets).toBe(1);
    expect(await ctx.prisma.ticket.count()).toBe(0);
  });
});
