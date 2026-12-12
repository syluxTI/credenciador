import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CliContext } from '../../src/cli/context.js';
import { buildTestDataContext } from '../../src/cli/lib/test-data/context.js';
import { removeTestData } from '../../src/cli/lib/test-data/remove.js';
import { seedTestData } from '../../src/cli/lib/test-data/seed.js';
import { createTestDatabase, type TestDatabase } from '../helpers/index.js';

const PASSWORD = 'Senha-De-Teste-Longa-1';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('CLI: test-data (dados de teste removíveis)', () => {
  let database: TestDatabase;
  let ctx: CliContext;
  let eventId: string;
  const real: { userId: string; customerId: string; orderId: string; milestoneReopenId: string; milestoneKeepId: string; productId: string } = {} as never;

  const count = async (): Promise<Record<string, number>> => {
    const p = ctx.prisma;
    return {
      users: await p.user.count(),
      customers: await p.customer.count(),
      tickets: await p.ticket.count(),
      orders: await p.order.count(),
      payments: await p.payment.count(),
      files: await p.storedFile.count(),
      notices: await p.notice.count(),
      validations: await p.ticketValidation.count(),
      products: await p.product.count(),
      milestones: await p.goalMilestone.count(),
      schedule: await p.scheduleItem.count(),
      categories: await p.ticketCategory.count(),
    };
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    ctx = buildTestDataContext(
      { DATABASE_URL: database.url, QR_TOKEN_SECRET: 'segredo-do-qr-para-teste-0123456789abcdef', NODE_ENV: 'test' },
      { needsQrSecret: true },
    );
    await ctx.prisma.$connect();
    const event = await ctx.prisma.event.create({
      data: {
        slug: 'evento-td',
        name: 'Evento TD',
        isDefault: true,
        status: 'ACTIVE',
        days: [new Date('2026-11-20T00:00:00Z'), new Date('2026-11-21T00:00:00Z')],
        goalWindowStart: new Date('2026-11-01T00:00:00Z'),
        goalWindowEnd: new Date('2026-11-30T00:00:00Z'),
      },
    });
    eventId = event.id;
  });
  afterAll(async () => {
    await ctx.prisma.$disconnect();
    await database.drop();
  });

  it('exige TEST_DATA_PASSWORD com ao menos 12 caracteres', async () => {
    await expect(seedTestData(ctx, 'curta')).rejects.toThrow(/TEST_DATA_PASSWORD/);
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('seed cria equipe, participantes, produtos, marcos e cronograma; é idempotente', async () => {
    const first = await seedTestData(ctx, PASSWORD);
    expect(first).toMatchObject({
      staffCreated: 9,
      participantsCreated: 40,
      productsCreated: 2,
      milestonesCreated: 4,
      scheduleCreated: 4,
      realMilestonesPresent: false,
    });
    const p = ctx.prisma;
    expect(await p.user.count({ where: { email: { endsWith: '@teste.mirante.local' } } })).toBe(9);
    const roles = (await p.user.findMany({ select: { roles: true } })).flatMap((u) => u.roles);
    expect(roles.filter((r) => r === 'SELLER')).toHaveLength(4);
    expect(roles.filter((r) => r === 'CREDENTIALER')).toHaveLength(3);
    const leader = await p.user.findFirstOrThrow({ where: { roles: { has: 'LEADER' } } });
    expect(await p.user.count({ where: { leaderId: leader.id } })).toBe(4);
    const admin = await p.user.findFirstOrThrow({ where: { roles: { has: 'ADMIN' } } });
    expect(admin).toMatchObject({ status: 'ACTIVE', mustChangePassword: false });
    expect(await ctx.passwords.verify(admin.passwordHash as string, PASSWORD)).toBe(true);
    expect(await p.ticket.count({ where: { status: 'PENDING', externalTicketId: { startsWith: 'TESTE-' }, digitalIssuedAt: { not: null } } })).toBe(40);
    expect(await p.ticket.findFirst({ where: { externalTicketId: 'TESTE-0001' } })).not.toBeNull();
    expect((await p.goalMilestone.findMany({ orderBy: { amountCents: 'asc' } })).map((m) => m.amountCents)).toEqual([200_000, 500_000, 1_000_000, 2_000_000]);
    expect(await p.product.count({ where: { name: { startsWith: '[TESTE] ' } } })).toBe(2);
    expect(await p.ticketCategory.count({ where: { name: { startsWith: '[TESTE] ' } } })).toBe(3);

    const second = await seedTestData(ctx, PASSWORD);
    expect(second).toMatchObject({ staffCreated: 0, participantsCreated: 0, productsCreated: 0, milestonesCreated: 0, scheduleCreated: 0 });
    expect(await p.user.count()).toBe(9);
    expect(await p.customer.count()).toBe(40);
    expect(await p.ticket.count()).toBe(40);
  });

  it('simula uso de teste e cria dados REAIS ao lado', async () => {
    const p = ctx.prisma;
    const seller = await p.user.findFirstOrThrow({ where: { email: 'vendedor1@teste.mirante.local' } });
    const cashier = await p.user.findFirstOrThrow({ where: { email: 'caixa@teste.mirante.local' } });
    const credentialer = await p.user.findFirstOrThrow({ where: { email: 'credenciador1@teste.mirante.local' } });
    const ticket = await p.ticket.findFirstOrThrow({ where: { externalTicketId: 'TESTE-0001' } });
    const testProduct = await p.product.findFirstOrThrow({ where: { name: '[TESTE] Produto A' } });

    // check-in de ingresso de teste
    const at = new Date();
    await p.ticket.update({ where: { id: ticket.id }, data: { status: 'VALIDATED', validatedAt: at } });
    await p.ticketValidation.create({
      data: { ticketId: ticket.id, eventId, eventDay: new Date('2026-11-20T00:00:00Z'), validatedById: credentialer.id, outcome: 'APPROVED', method: 'QR_EXTERNAL', requestId: randomUUID() },
    });
    await p.badgeLabelPrint.create({
      data: { ticketId: ticket.id, eventId, kind: 'CHECKIN', printedById: credentialer.id, clientRequestId: randomUUID() },
    });
    // pedidos de impressão remota: um do ingresso de teste (cascata) e um de INGRESSO REAL pedido por conta de teste (Restrict)
    await p.badgeLabelPrintJob.create({ data: { ticketId: ticket.id, eventId, kind: 'CHECKIN', requestedById: credentialer.id, clientRequestId: randomUUID() } });
    const realTicketOfTestUser = await p.ticket.create({ data: { eventId, customerId: (await p.customer.create({ data: { document: '39053344705', documentType: 'CPF', name: 'Ana Real', nameSearch: 'ana real', email: 'ana@empresa.com.br' } })).id, status: 'PENDING', source: 'SPREADSHEET' } });
    await p.badgeLabelPrintJob.create({ data: { ticketId: realTicketOfTestUser.id, eventId, kind: 'REPRINT', requestedById: credentialer.id, clientRequestId: randomUUID() } });
    await p.checkinIncident.create({
      data: { eventId, eventDay: new Date('2026-11-20T00:00:00Z'), kind: 'INVALID_QR', reportedById: credentialer.id, payloadHash: 'a'.repeat(64) },
    });

    // pedido fechado e pago com comprovante, por vendedor de teste; aviso de venda; marco atingido
    const order = await p.order.create({
      data: {
        eventId, customerId: ticket.customerId, ticketId: ticket.id, channel: 'SELLER', status: 'PAID', sellerId: seller.id, createdById: seller.id,
        subtotalCents: 250_000, totalCents: 250_000, closedAt: at, paidAt: at,
        items: { create: [{ productId: testProduct.id, condition: 'CASH', unitPriceCents: 250_000 }] },
      },
    });
    const file = await p.storedFile.create({
      data: { purpose: 'PAYMENT_RECEIPT', mimeType: 'image/png', sizeBytes: PNG.length, sha256: 'b'.repeat(64), content: new Uint8Array(PNG), uploadedById: cashier.id },
    });
    await p.payment.create({
      data: { orderId: order.id, method: 'PIX', amountCents: 250_000, receiptFileId: file.id, registeredById: cashier.id, clientRequestId: randomUUID() },
    });
    await p.notice.create({ data: { eventId, kind: 'SALE', body: 'Venda de teste', sentAt: at, metadata: { orderId: order.id } } });
    const marco1 = await p.goalMilestone.findFirstOrThrow({ where: { prize: '[TESTE] Marco 1' } });
    await p.goalMilestone.update({ where: { id: marco1.id }, data: { reachedAt: at, reachedPaidCents: 250_000 } });
    await p.notice.create({ data: { eventId, kind: 'MILESTONE', body: 'Marco de teste', sentAt: at, metadata: { milestoneId: marco1.id } } });
    await p.session.create({ data: { userId: seller.id, tokenHash: 'c'.repeat(64), idleExpiresAt: new Date(Date.now() + 1e6), expiresAt: new Date(Date.now() + 2e6) } });
    await p.staffAccessDay.create({ data: { userId: seller.id, day: new Date('2026-11-20T00:00:00Z'), firstSeenAt: at, lastSeenAt: at } });

    // dados REAIS ao lado
    const realUser = await p.user.create({
      data: { roles: ['SELLER'], status: 'ACTIVE', name: 'Maria Real', displayName: 'Maria R.', email: 'maria@empresa.com.br', cpf: '52998224725', passwordHash: 'x' },
    });
    const realCustomer = await p.customer.create({ data: { document: '11144477735', documentType: 'CPF', name: 'João Real', nameSearch: 'joao real', email: 'joao@empresa.com.br' } });
    const realProduct = await p.product.create({ data: { eventId, name: 'Produto Real', cashPriceCents: 100_000 } });
    const realOrder = await p.order.create({
      data: {
        eventId, customerId: realCustomer.id, channel: 'SELLER', status: 'PAID', sellerId: realUser.id, createdById: realUser.id,
        subtotalCents: 100_000, totalCents: 100_000, closedAt: at, paidAt: at,
        items: { create: [{ productId: realProduct.id, condition: 'CASH', unitPriceCents: 100_000 }] },
      },
    });
    await p.notice.create({ data: { eventId, kind: 'SALE', body: 'Venda real', sentAt: at, metadata: { orderId: realOrder.id }, authorId: realUser.id } });
    // marco real (150 mil) só atingido graças ao pedido de teste; outro (80 mil) atingido pelo real
    const reopen = await p.goalMilestone.create({ data: { eventId, amountCents: 150_000, prize: 'Marco real alto', reachedAt: at, reachedPaidCents: 350_000 } });
    const keep = await p.goalMilestone.create({ data: { eventId, amountCents: 80_000, prize: 'Marco real baixo', reachedAt: at, reachedPaidCents: 80_000 } });
    Object.assign(real, { userId: realUser.id, customerId: realCustomer.id, orderId: realOrder.id, milestoneReopenId: reopen.id, milestoneKeepId: keep.id, productId: realProduct.id });
  });

  it('remove --dry-run só conta: nada some', async () => {
    const before = await count();
    const dry = await removeTestData(ctx, { dryRun: true });
    expect(await count()).toEqual(before);
    expect(dry).toMatchObject({
      dryRun: true, users: 9, customers: 40, tickets: 40, orders: 1, payments: 1, receiptFiles: 1,
      validations: 1, incidents: 1, labelPrints: 1, printJobs: 2, products: 2, milestones: 4, scheduleItems: 4, categories: 3, milestonesReopened: 1,
    });
    expect(dry.notices).toBe(2); // venda de teste + marco de teste
  });

  it('remove --customers-only tira só participantes e vendas de teste: equipe, produtos, metas e cronograma ficam', async () => {
    const p = ctx.prisma;
    const users = await p.user.count();
    const products = await p.product.count();
    const milestones = await p.goalMilestone.count();
    const schedule = await p.scheduleItem.count();
    const categories = await p.ticketCategory.count();
    const dry = await removeTestData(ctx, { dryRun: true, customersOnly: true });
    expect(dry).toMatchObject({ users: 0, customers: 40, tickets: 40, products: 0, milestones: 0, scheduleItems: 0, categories: 0 });
    const result = await removeTestData(ctx, { dryRun: false, customersOnly: true });
    expect(result.customers).toBe(40);
    expect(await p.user.count()).toBe(users);
    expect((await p.customer.findMany({ select: { id: true } })).map((c) => c.id)).toContain(real.customerId);
    expect(await p.customer.count({ where: { email: { endsWith: '@teste.mirante.local' } } })).toBe(0);
    expect(await p.ticket.count({ where: { externalTicketId: { startsWith: 'TESTE-' } } })).toBe(0);
    expect(await p.order.count({ where: { customer: { email: { endsWith: '@teste.mirante.local' } } } })).toBe(0);
    expect((await p.order.findMany({ select: { id: true } })).map((o) => o.id)).toContain(real.orderId);
    expect(await p.ticketValidation.count({ where: { ticket: { externalTicketId: { startsWith: 'TESTE-' } } } })).toBe(0);
    expect(await p.product.count()).toBe(products);
    expect(await p.goalMilestone.count()).toBe(milestones);
    expect(await p.scheduleItem.count()).toBe(schedule);
    expect(await p.ticketCategory.count()).toBe(categories);
  });

  it('remove apaga todo o teste, mantém o real e reabre o marco; o segundo remove não faz nada', async () => {
    const p = ctx.prisma;
    const result = await removeTestData(ctx, { dryRun: false });
    expect(result.dryRun).toBe(false);
    expect(await p.user.findMany({ select: { email: true } })).toEqual([{ email: 'maria@empresa.com.br' }]);
    expect((await p.customer.findMany({ select: { id: true } })).map((c) => c.id)).toContain(real.customerId);
    expect(await p.ticket.count()).toBe(1); // só o ingresso real
    expect(await p.badgeLabelPrintJob.count()).toBe(0);
    expect((await p.order.findMany({ select: { id: true } })).map((o) => o.id)).toEqual([real.orderId]);
    expect(await p.orderItem.count()).toBe(1);
    expect(await p.payment.count()).toBe(0);
    expect(await p.storedFile.count()).toBe(0);
    expect(await p.ticketValidation.count()).toBe(0);
    expect(await p.checkinIncident.count()).toBe(0);
    expect(await p.badgeLabelPrint.count()).toBe(0);
    expect(await p.session.count()).toBe(0);
    expect(await p.staffAccessDay.count()).toBe(0);
    expect((await p.notice.findMany({ select: { body: true } })).map((n) => n.body)).toEqual(['Venda real']);
    expect((await p.product.findMany({ select: { id: true } })).map((x) => x.id)).toEqual([real.productId]);
    expect(await p.scheduleItem.count()).toBe(0);
    expect(await p.ticketCategory.count()).toBe(0);
    const marcos = await p.goalMilestone.findMany({ orderBy: { amountCents: 'asc' } });
    expect(marcos.map((m) => [m.prize, m.reachedAt !== null])).toEqual([['Marco real baixo', true], ['Marco real alto', false]]);
    expect(await p.auditLog.count()).toBeGreaterThan(0); // a trilha de auditoria permanece

    const again = await removeTestData(ctx, { dryRun: false });
    expect(again).toMatchObject({ users: 0, customers: 0, tickets: 0, orders: 0, validations: 0, notices: 0, products: 0, milestones: 0, milestonesReopened: 0 });
    expect(await p.user.count()).toBe(1);
    expect(await p.order.count()).toBe(1);
  });

  it('um produto [TESTE] usado em pedido real é mantido (nada real é apagado)', async () => {
    const p = ctx.prisma;
    await seedTestData(ctx, PASSWORD);
    const product = await p.product.findFirstOrThrow({ where: { name: '[TESTE] Produto B' } });
    const realCustomer = await p.customer.findFirstOrThrow({ where: { document: '11144477735' } });
    const realUser = await p.user.findFirstOrThrow({ where: { email: 'maria@empresa.com.br' } });
    await p.order.create({
      data: {
        eventId, customerId: realCustomer.id, channel: 'SELLER', status: 'CLOSED', sellerId: realUser.id, createdById: realUser.id,
        subtotalCents: 300_000, totalCents: 300_000, closedAt: new Date(),
        items: { create: [{ productId: product.id, condition: 'CASH', unitPriceCents: 300_000 }] },
      },
    });
    const result = await removeTestData(ctx, { dryRun: false });
    expect(result.keptBecauseReal.join(' ')).toMatch(/produto/);
    expect(await p.product.count({ where: { name: '[TESTE] Produto B' } })).toBe(1);
    expect(await p.product.count({ where: { name: '[TESTE] Produto A' } })).toBe(0);
    expect(await p.order.count()).toBe(2);
    expect(await p.user.count()).toBe(1);
  });
});
