/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RealtimeService } from '../../src/core/realtime/realtime.service.js';
import { GoalService } from '../../src/modules/goal/goal.service.js';
import {
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';
import { createProduct, createSale } from './sales-factory.js';

describe('meta global', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let seller: TestClient;
  let adminId: string;
  let sellerId: string;
  let eventId: string;
  let productId: string;
  let goal: GoalService;
  const m1 = 1_000_000; // R$ 10.000 (fictício)
  const m2 = 2_000_000;

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    adminId = a.user.id;
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const s = await createStaffUser(ctx, 'SELLER');
    sellerId = s.user.id;
    seller = await loginAs(ctx, { identifier: s.user.email, password: s.password });
    const event = await createEvent(ctx, {
      days: [new Date('2026-11-20'), new Date('2026-11-21')],
      goalWindowStart: new Date('2020-01-01'),
      goalWindowEnd: new Date('2099-12-31'),
    });
    eventId = event.id;
    const product = await createProduct(ctx, eventId, 'Produto Ref', 50_000);
    productId = product.id;
    await ctx.prisma.event.update({ where: { id: eventId }, data: { goalReferenceProductId: productId } });
    goal = ctx.app.get(GoalService);
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('tempo real: mudar a janela da meta ou o produto de referência publica meta:atualizada para todos', async () => {
    const publish = vi.spyOn(ctx.app.get(RealtimeService), 'publish');
    const goalPublishes = () => publish.mock.calls.filter(([name]) => name === 'meta:atualizada').length;
    await admin.patch(`/events/${eventId}`).send({ goalWindowStart: '2026-01-01' }).expect(200);
    await vi.waitFor(() => expect(goalPublishes()).toBe(1));
    await admin.patch(`/products/${productId}`).send({ description: 'Descrição nova', maxInstallments: 10 }).expect(200);
    await vi.waitFor(() => expect(goalPublishes()).toBe(2));
    expect(publish.mock.calls.find(([name]) => name === 'meta:atualizada')?.[2]).toEqual({ all: true });
    publish.mockRestore();
  });

  it('exige perfil: marcos só ADMIN, leitura qualquer da equipe', async () => {
    await seller.get('/goal').expect(200);
    await seller.post('/goal/milestones').send({ amountCents: m1, prize: 'Prêmio A' }).expect(403);
    await seller.delete('/goal/milestones/00000000-0000-7000-8000-000000000000').expect(403);
  });

  it('CRUD de marcos: valor duplicado, marco atingido só muda prêmio e não é removido', async () => {
    const created = await admin.post('/goal/milestones').send({ amountCents: m1, prize: 'Prêmio A' }).expect(201);
    expect(created.body).toMatchObject({ amountCents: m1, prize: 'Prêmio A', reachedAt: null });
    await admin.post('/goal/milestones').send({ amountCents: m1, prize: 'Outro' }).expect(409);
    const second = await admin.post('/goal/milestones').send({ amountCents: m2, prize: 'Prêmio B' }).expect(201);
    await admin.patch(`/goal/milestones/${second.body.id}`).send({ prize: 'Prêmio B2' }).expect(200);
    const logs = await ctx.prisma.auditLog.count({ where: { action: 'goal.milestone_created' } });
    expect(logs).toBe(2);
    await admin.delete(`/goal/milestones/${second.body.id}`).expect(204);
    await admin.post('/goal/milestones').send({ amountCents: m2, prize: 'Prêmio B' }).expect(201);
  });

  it('só conta pagos; ignora abertos, fechados e cancelados; estorno parcial desconta', async () => {
    const base = { eventId, sellerId, createdById: adminId, productId };
    await createSale(ctx, { ...base, status: 'OPEN', totalCents: 500_000 });
    await createSale(ctx, { ...base, status: 'CLOSED', totalCents: 500_000 });
    await createSale(ctx, { ...base, status: 'CANCELED', totalCents: 500_000 });
    let status = await goal.getStatus(eventId);
    expect(status.paidCents).toBe(0);
    expect(status.nextMilestone?.amountCents).toBe(m1);
    await createSale(ctx, { ...base, status: 'PAID', totalCents: 400_000, refundedCents: 100_000, items: 2 });
    status = await goal.getStatus(eventId);
    expect(status.paidCents).toBe(300_000);
    expect(status.paidOrders).toBe(1);
    expect(status.paidItems).toBe(2);
    expect(status.nextMilestone?.remainingCents).toBe(m1 - 300_000);
    expect(status.targetCents).toBe(m2);
    expect(status.remainingInReferenceUnits).toBe(Math.ceil((m1 - 300_000) / 60_000));
    expect(status.lastSale?.productLabel).toBe('Produto Ref + 1');
  });

  it('marco dispara uma única vez (aviso e auditoria), mesmo com recálculos repetidos e concorrentes', async () => {
    const base = { eventId, sellerId, createdById: adminId, productId };
    await createSale(ctx, { ...base, status: 'CONTRACT_SIGNED', totalCents: 800_000 });
    await Promise.all([goal.recalculate(eventId), goal.recalculate(eventId), goal.recalculate(eventId)]);
    await goal.recalculate(eventId);
    const marco = await ctx.prisma.goalMilestone.findFirstOrThrow({ where: { eventId, amountCents: m1 } });
    expect(marco.reachedAt).not.toBeNull();
    expect(marco.reachedPaidCents).toBe(1_100_000);
    expect(await ctx.prisma.notice.count({ where: { eventId, kind: 'MILESTONE' } })).toBe(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'goal.milestone_reached' } })).toBe(1);
    const next = await ctx.prisma.goalMilestone.findFirstOrThrow({ where: { eventId, amountCents: m2 } });
    expect(next.reachedAt).toBeNull();

    // Cancelamento posterior não desfaz o marco.
    await ctx.prisma.order.updateMany({ where: { eventId, status: 'CONTRACT_SIGNED' }, data: { refundedCents: 800_000 } });
    await goal.recalculate(eventId);
    expect((await goal.getStatus(eventId)).paidCents).toBe(300_000);
    expect((await ctx.prisma.goalMilestone.findUniqueOrThrow({ where: { id: marco.id } })).reachedAt).not.toBeNull();
    expect(await ctx.prisma.notice.count({ where: { eventId, kind: 'MILESTONE' } })).toBe(1);
  });

  it('marco criado abaixo do valor já pago é marcado como atingido na hora', async () => {
    const created = await admin.post('/goal/milestones').send({ amountCents: 100_000, prize: 'Prêmio retroativo' }).expect(201);
    const row = await ctx.prisma.goalMilestone.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(row.reachedAt).not.toBeNull();
    expect(await ctx.prisma.notice.count({ where: { eventId, kind: 'MILESTONE' } })).toBe(2);
    await ctx.prisma.goalMilestone.delete({ where: { id: created.body.id } });
  });

  it('marco atingido: valor não muda e não é removido (MILESTONE_REACHED), prêmio muda', async () => {
    const marco = await ctx.prisma.goalMilestone.findFirstOrThrow({ where: { eventId, amountCents: m1 } });
    const del = await admin.delete(`/goal/milestones/${marco.id}`).expect(409);
    expect(del.body.code).toBe('MILESTONE_REACHED');
    const patch = await admin.patch(`/goal/milestones/${marco.id}`).send({ amountCents: m1 + 1 }).expect(409);
    expect(patch.body.code).toBe('MILESTONE_REACHED');
    await admin.patch(`/goal/milestones/${marco.id}`).send({ prize: 'Novo prêmio' }).expect(200);
  });

  it('respeita a janela da meta (pagamento fora da janela não conta)', async () => {
    await ctx.prisma.event.update({
      where: { id: eventId },
      data: { goalWindowStart: new Date('2030-01-01'), goalWindowEnd: new Date('2030-01-02') },
    });
    expect((await goal.getStatus(eventId)).paidCents).toBe(0);
    const res = await seller.get('/goal').expect(200);
    expect(res.body.paidCents).toBe(0);
  });
});
