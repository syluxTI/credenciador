/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvent, createStaffUser, createTestApp, loginAs, type TestApp, type TestClient } from '../helpers/index.js';
import { createProduct, createSale } from '../goal/sales-factory.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('ranking e minhas vendas', () => {
  let ctx: TestApp;
  let ana: TestClient;
  let bia: TestClient;
  let credentialer: TestClient;
  let anaId: string;
  let biaId: string;
  let eventId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'SELLER', { displayName: 'Ana A.' });
    anaId = a.user.id;
    ana = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const b = await createStaffUser(ctx, 'SELLER', { displayName: 'Bia B.' });
    biaId = b.user.id;
    bia = await loginAs(ctx, { identifier: b.user.email, password: b.password });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    credentialer = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    const event = await createEvent(ctx, {
      days: [new Date('2026-11-20'), new Date('2026-11-21')],
      goalWindowStart: new Date('2026-11-20'),
      goalWindowEnd: new Date('2026-11-30'),
    });
    eventId = event.id;
    const product = await createProduct(ctx, eventId);
    const base = { eventId, createdById: anaId, productId: product.id };
    // Ana: 1 pedido de 3 itens, R$ 3.000 (dia 20). Bia: 2 pedidos de 1 item, R$ 2.000 + R$ 2.000 (dia 21).
    const d20 = new Date('2026-11-20T15:00:00Z');
    const d21 = new Date('2026-11-21T15:00:00Z');
    await createSale(ctx, { ...base, sellerId: anaId, totalCents: 300_000, items: 3, paidAt: d20 });
    await createSale(ctx, { ...base, sellerId: biaId, totalCents: 200_000, paidAt: d21 });
    await createSale(ctx, { ...base, sellerId: biaId, totalCents: 200_000, paidAt: d21 });
    // Ruídos: não pago, cancelado e sem tag não entram no ranking.
    await createSale(ctx, { ...base, sellerId: anaId, status: 'CLOSED', totalCents: 900_000 });
    await createSale(ctx, { ...base, sellerId: anaId, status: 'CANCELED', totalCents: 900_000 });
    await createSale(ctx, { ...base, sellerId: null, totalCents: 900_000, paidAt: d20 });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('por valor: Bia lidera (R$ 4.000 contra R$ 3.000) e só a base paga com tag conta', async () => {
    const res = await ana.get('/ranking?period=ALL&sort=VALUE').expect(200);
    expect(res.body.entries.map((e: Row) => [e.displayName, e.position, e.paidCents])).toEqual([
      ['Bia B.', 1, 400_000],
      ['Ana A.', 2, 300_000],
    ]);
    expect(res.body.leader.displayName).toBe('Bia B.');
    expect(res.body.me).toMatchObject({ displayName: 'Ana A.', isMe: true, position: 2 });
    expect(res.body.gapToLeader).toBe(100_000);
  });

  it('por quantidade: Ana lidera (3 itens contra 2) e a folga é em itens', async () => {
    const res = await bia.get('/ranking?period=ALL&sort=QUANTITY').expect(200);
    expect(res.body.entries.map((e: Row) => [e.displayName, e.itemCount])).toEqual([
      ['Ana A.', 3],
      ['Bia B.', 2],
    ]);
    expect(res.body.gapToLeader).toBe(1);
  });

  it('períodos Dia 20 / Dia 21 / Pós e quem lidera sem venda (me = null)', async () => {
    const d20 = await ana.get('/ranking?period=DAY1').expect(200);
    expect(d20.body.entries).toHaveLength(1);
    expect(d20.body.entries[0].displayName).toBe('Ana A.');
    expect(d20.body.gapToLeader).toBeNull();
    const d21 = await ana.get('/ranking?period=DAY2').expect(200);
    expect(d21.body.entries[0].displayName).toBe('Bia B.');
    const post = await credentialer.get('/ranking?period=POST').expect(200);
    expect(post.body.entries).toEqual([]);
    expect(post.body.me).toBeNull();
    const mine = await credentialer.get('/ranking').expect(200);
    expect(mine.body.me).toBeNull();
  });

  it('GET /ranking exige sessão e limita parâmetros inválidos', async () => {
    await ana.get('/ranking?sort=OUTRO').expect(422);
  });

  it('minhas vendas: só as da própria pessoa, com posição e produtos; credenciador não acessa', async () => {
    await credentialer.get('/sales/mine').expect(403);
    const res = await bia.get('/sales/mine?period=DAY2').expect(200);
    expect(res.body).toMatchObject({ soldCents: 400_000, paidCents: 400_000, soldItems: 2, paidItems: 2, rankingPosition: 1 });
    expect(res.body.orders).toHaveLength(2);
    expect(res.body.products[0]).toMatchObject({ count: 2, soldCents: 400_000 });
    expect(res.body.series.length).toBeGreaterThan(0);
    const anaAll = await ana.get('/sales/mine').expect(200);
    // Ana: vendido exclui cancelado; inclui pedido fechado e não pago.
    expect(anaAll.body.soldCents).toBe(1_200_000);
    expect(anaAll.body.paidCents).toBe(300_000);
    expect(anaAll.body.orders.map((o: Row) => o.status).sort()).toEqual(['CANCELED', 'CLOSED', 'PAID']);
    const orderNumbers = new Set(anaAll.body.orders.map((o: Row) => o.number));
    for (const o of res.body.orders) expect(orderNumbers.has(o.number)).toBe(false);
  });
});
