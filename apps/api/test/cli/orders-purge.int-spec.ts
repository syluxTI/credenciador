import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/modules/audit/audit.service.js';
import { purgeOrders } from '../../src/cli/lib/orders-purge.js';
import { closedOrder, createSalesWorld, newCustomer, openOrder, paidOrder, pay, type SalesWorld } from '../orders/sales-fixtures.js';

describe('CLI: orders-purge (remove todas as vendas do evento)', () => {
  let world: SalesWorld;
  let cli: { prisma: SalesWorld['ctx']['prisma']; audit: AuditService };

  beforeAll(async () => {
    world = await createSalesWorld();
    cli = { prisma: world.ctx.prisma, audit: new AuditService(world.ctx.prisma) };
  });
  afterAll(async () => {
    await world.ctx.close();
  });

  it('simula sem apagar; aplica removendo pedidos, pagamentos, comprovantes, aprovações e avisos; mantém participantes', async () => {
    const { prisma } = world.ctx;
    const c1 = await newCustomer(world);
    const c2 = await newCustomer(world);
    const c3 = await newCustomer(world);
    await paidOrder(world, world.anna, c1.id);
    const review = (await closedOrder(world.bruno, c2.id, world.product.id)) as { id: string; totalCents: number };
    await pay(world, world.bruno, review.id, review.totalCents, { confirmDuplicate: true });
    await openOrder(world.carla, c3.id, [{ productId: world.second.id, condition: 'CASH' }]);
    const milestone = await prisma.goalMilestone.create({
      data: { eventId: world.event.id, amountCents: 1_000, prize: 'Marco', reachedAt: new Date(), reachedPaidCents: 1_000 },
    });
    await prisma.notice.create({
      data: { eventId: world.event.id, kind: 'MILESTONE', body: 'Marco atingido', sentAt: new Date(), metadata: { milestoneId: milestone.id } },
    });
    const keep = await prisma.notice.create({ data: { eventId: world.event.id, kind: 'ANNOUNCEMENT', body: 'Comunicado', sentAt: new Date() } });

    const dry = await purgeOrders(cli, { dryRun: true });
    expect(dry.orders).toHaveLength(3);
    expect(dry).toMatchObject({ payments: 2, receiptFiles: 2, paymentApprovals: 1, milestonesReset: 1 });
    expect(dry.notices).toBeGreaterThanOrEqual(2);
    expect(await prisma.order.count()).toBe(3);

    await purgeOrders(cli, { dryRun: false });
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.orderItem.count()).toBe(0);
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.paymentApproval.count()).toBe(0);
    expect(await prisma.storedFile.count({ where: { purpose: 'PAYMENT_RECEIPT' } })).toBe(0);
    expect(await prisma.notice.findMany({ select: { id: true } })).toEqual([{ id: keep.id }]);
    expect((await prisma.goalMilestone.findUniqueOrThrow({ where: { id: milestone.id } })).reachedAt).toBeNull();
    expect(await prisma.customer.count({ where: { id: { in: [c1.id, c2.id, c3.id] } } })).toBe(3);
    expect(await prisma.auditLog.count({ where: { action: 'order.deleted' } })).toBe(3);

    const again = await purgeOrders(cli, { dryRun: false });
    expect(again.orders).toHaveLength(0);
  });
});
