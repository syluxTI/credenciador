/* eslint-disable @typescript-eslint/no-unsafe-member-access -- o corpo das respostas do supertest é `any` */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createCategory,
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  createTicket,
  loginAs,
  anonymous,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

const DAY1 = new Date('2026-11-20T00:00:00Z');
const DAY2 = new Date('2026-11-21T00:00:00Z');

describe('painel e relatórios (F19)', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let leader: TestClient;
  let leaderId: string;
  let eventId: string;
  let sellerA: string;
  let sellerB: string;
  let cashierId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    const event = await createEvent(ctx, { days: [DAY1, DAY2], goalWindowStart: DAY1, goalWindowEnd: DAY2, expectedAttendance: 10 });
    eventId = event.id;
    const adminUser = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: adminUser.user.email, password: adminUser.password });
    const leaderUser = await createStaffUser(ctx, 'LEADER');
    leaderId = leaderUser.user.id;
    leader = await loginAs(ctx, { identifier: leaderUser.user.email, password: leaderUser.password });
    sellerA = (await createStaffUser(ctx, 'SELLER', { leaderId })).user.id;
    sellerB = (await createStaffUser(ctx, 'SELLER')).user.id;
    cashierId = (await createStaffUser(ctx, 'CASHIER')).user.id;
    const credentialer = (await createStaffUser(ctx, 'CREDENTIALER')).user.id;

    // Check-ins: A no dia 1 (QR, 9h30 local) e nos dois dias; B só no dia 2 (manual).
    const vip = await createCategory(ctx, event, 'Ingresso VIP');
    const a = await createTicket(ctx, { event, category: vip });
    const b = await createTicket(ctx, { event, category: vip });
    await createTicket(ctx, { event, category: vip }); // ausente
    const base = { eventId, validatedById: credentialer, outcome: 'APPROVED' as const };
    await ctx.prisma.ticketValidation.create({ data: { ...base, ticketId: a.ticket.id, eventDay: DAY1, method: 'QR_EXTERNAL', createdAt: new Date('2026-11-20T12:30:00Z') } });
    await ctx.prisma.ticketValidation.create({ data: { ...base, ticketId: a.ticket.id, eventDay: DAY2, method: 'QR_EXTERNAL', createdAt: new Date('2026-11-21T13:10:00Z') } });
    await ctx.prisma.ticketValidation.create({ data: { ...base, ticketId: b.ticket.id, eventDay: DAY2, method: 'MANUAL_SEARCH', createdAt: new Date('2026-11-21T13:40:00Z') } });
    await ctx.prisma.checkinIncident.create({ data: { eventId, eventDay: DAY1, kind: 'INVALID_QR', reportedById: credentialer } });

    // Vendas (valores fictícios): A paga R$ 1.000 no dia 1, B paga R$ 500 no dia 2, caixa direto R$ 300 pago, 1 fechada.
    const product = await ctx.prisma.product.create({ data: { eventId, name: 'Produto Teste', cashPriceCents: 100_000 } });
    const customer = await createCustomer(ctx);
    const mk = async (data: { sellerId: string | null; total: number; status: 'CLOSED' | 'PAID'; closedAt: string; paidAt?: string; channel?: 'SELLER' | 'CASHIER' }) =>
      ctx.prisma.order.create({
        data: {
          eventId,
          customerId: customer.id,
          channel: data.channel ?? 'SELLER',
          status: data.status,
          sellerId: data.sellerId,
          createdById: data.sellerId ?? cashierId,
          subtotalCents: data.total,
          totalCents: data.total,
          closedAt: new Date(data.closedAt),
          paidAt: data.paidAt ? new Date(data.paidAt) : null,
          items: { create: [{ productId: product.id, condition: 'CASH', unitPriceCents: data.total }] },
        },
      });
    const paid1 = await mk({ sellerId: sellerA, total: 100_000, status: 'PAID', closedAt: '2026-11-20T15:00:00Z', paidAt: '2026-11-20T16:00:00Z' });
    await mk({ sellerId: sellerB, total: 50_000, status: 'PAID', closedAt: '2026-11-21T15:00:00Z', paidAt: '2026-11-21T16:00:00Z' });
    await mk({ sellerId: null, total: 30_000, status: 'PAID', closedAt: '2026-11-20T17:00:00Z', paidAt: '2026-11-20T17:30:00Z', channel: 'CASHIER' });
    await mk({ sellerId: sellerA, total: 20_000, status: 'CLOSED', closedAt: '2026-11-20T18:00:00Z' });

    const file = await ctx.prisma.storedFile.create({
      data: { purpose: 'PAYMENT_RECEIPT', mimeType: 'image/png', sizeBytes: 1, sha256: createHash('sha256').update('x').digest('hex'), content: Buffer.from('x'), uploadedById: cashierId },
    });
    await ctx.prisma.payment.create({
      data: { orderId: paid1.id, method: 'PIX', amountCents: 100_000, receiptFileId: file.id, registeredById: cashierId, clientRequestId: randomUUID(), createdAt: new Date('2026-11-20T16:00:00Z') },
    });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('perfis: anônimo 401; só ADMIN vê overview/checkins/finance/export; vendas aceita LEADER e nega SELLER', async () => {
    await anonymous(ctx).get('/reports/overview').expect(401);
    const seller = await createStaffUser(ctx, 'SELLER');
    const sc = await loginAs(ctx, { identifier: seller.user.email, password: seller.password });
    for (const path of ['/reports/overview', '/reports/checkins', '/reports/finance', '/reports/sales', '/reports/export/orders']) {
      expect((await sc.get(path)).status, `SELLER ${path}`).toBe(403);
    }
    for (const path of ['/reports/overview', '/reports/checkins', '/reports/finance', '/reports/export/orders']) {
      expect((await leader.get(path)).status, `LEADER ${path}`).toBe(403);
    }
    await leader.get('/reports/sales').expect(200);
  });

  it('visão geral do dia 1: presentes, esperados, pagas, aguardando e sem credenciamento', async () => {
    const res = await admin.get('/reports/overview?period=DAY1').expect(200);
    expect(res.body.checkins).toEqual({ present: 1, expected: 10 });
    expect(res.body.sales).toMatchObject({
      paidCents: 130_000,
      paidItems: 2,
      awaitingPaymentCount: 1,
      awaitingPaymentCents: 20_000,
      directPaidCents: 30_000,
    });
    expect(res.body.arrivalsByHour).toEqual([{ hour: 9, count: 1 }]);
    expect(res.body.peakHour).toBe(9);
    expect(res.body.qrShare).toBe(1);
    expect(res.body.ranking[0]).toMatchObject({ position: 1, paidCents: 100_000 });
    expect(res.body.goal.paidCents).toBe(180_000);
  });

  it('credenciamento: consolidado, por método, ocorrências, no-show e retenção', async () => {
    const res = await admin.get('/reports/checkins?period=ALL').expect(200);
    expect(res.body.present).toBe(2);
    expect(res.body.byMethod).toEqual(expect.arrayContaining([{ method: 'QR_EXTERNAL', count: 2 }, { method: 'MANUAL_SEARCH', count: 1 }]));
    expect(res.body.incidents).toEqual([{ kind: 'INVALID_QR', count: 1 }]);
    expect(res.body.noShow[0]).toMatchObject({ category: 'Ingresso VIP', tier: 'VIP', origin: 'SALE', expected: 3, present: 2, absent: 1 });
    expect(res.body.retention).toEqual({ day1: 1, day2: 2, both: 1 });
    const day2 = await admin.get('/reports/checkins?period=DAY2').expect(200);
    expect(day2.body.present).toBe(2);
    expect(day2.body.range).toEqual({ from: '2026-11-21', to: '2026-11-21' });
  });

  it('vendas: admin vê tudo; líder só o time (sem venda direta nem de outro time)', async () => {
    const all = await admin.get('/reports/sales?period=ALL').expect(200);
    expect(all.body.scopeLabel).toBeNull();
    expect(all.body.totals).toMatchObject({ soldCents: 200_000, paidCents: 180_000, orders: 4, items: 4 });
    expect(all.body.bySellerVsDirect).toEqual({ sellerPaidCents: 150_000, directPaidCents: 30_000 });
    expect(all.body.funnel).toMatchObject({ closed: 1, paid: 3 });
    expect(all.body.byProduct[0]).toMatchObject({ items: 4, paidCents: 180_000 });

    const team = await leader.get('/reports/sales?period=ALL').expect(200);
    expect(team.body.scopeLabel).toMatch(/^Time /);
    expect(team.body.totals).toMatchObject({ soldCents: 120_000, paidCents: 100_000, orders: 2 });
    expect(team.body.bySellerVsDirect.directPaidCents).toBe(0);
    expect(team.body.ranking).toHaveLength(1);
    expect(team.body.ranking[0].userId).toBe(sellerA);
  });

  it('funil do líder: pedido em montagem (sem tag) criado por alguém do time conta em "Em montagem"', async () => {
    const before = (await leader.get('/reports/sales?period=ALL').expect(200)).body.funnel.open as number;
    const customer = await createCustomer(ctx);
    await ctx.prisma.order.create({
      data: { eventId, customerId: customer.id, channel: 'SELLER', status: 'OPEN', sellerId: null, createdById: sellerA, subtotalCents: 1000, totalCents: 1000 },
    });
    expect((await leader.get('/reports/sales?period=ALL').expect(200)).body.funnel.open).toBe(before + 1);
  });

  it('financeiro: por forma, conferência e pendente', async () => {
    const res = await admin.get('/reports/finance?period=DAY1').expect(200);
    expect(res.body.byMethod).toEqual([{ method: 'PIX', count: 1, amountCents: 100_000 }]);
    expect(res.body.reconciliation.registered).toEqual({ count: 1, amountCents: 100_000 });
    expect(res.body.pendingCents).toBe(20_000);
  });

  it('exportação CSV: BOM, separador ;, divisão 80/20 da NF, auditoria e dataset inválido', async () => {
    const res = await admin.get('/reports/export/invoices?period=ALL').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('mirante-invoices-all.csv');
    const body = res.text;
    expect(body.charCodeAt(0)).toBe(0xfeff);
    expect(body).toContain('Pedido;Pago em;');
    expect(body).toContain('1000,00;800,00;200,00');
    expect(body).not.toContain('*'); // nota fiscal: documento completo, sem máscara
    expect(body).toContain('SEM DADOS DE FATURAMENTO');
    const sellers = (await admin.get('/reports/export/sales-by-seller?period=DAY1').expect(200)).text;
    expect(sellers).toContain('1000,00');
    expect(sellers).toContain('Sem credenciamento');
    await admin.get('/reports/export/inexistente').expect(422);
    const logs = await ctx.prisma.auditLog.count({ where: { action: 'report.exported' } });
    expect(logs).toBeGreaterThanOrEqual(2);
  });
});
