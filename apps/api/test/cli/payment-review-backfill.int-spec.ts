import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/modules/audit/audit.service.js';
import { backfillPaymentReview } from '../../src/cli/lib/payment-review-backfill.js';
import { createCustomer, createEvent, createStaffUser, createTestApp, type TestApp } from '../helpers/index.js';

describe('CLI: payment-review-backfill (vendas pagas voltam para aprovação)', () => {
  let ctx: TestApp;
  let cli: { prisma: TestApp['prisma']; audit: AuditService };

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
    cli = { prisma: ctx.prisma, audit: new AuditService(ctx.prisma) };
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('simula sem gravar; aplica PAID/CONTRACT_SIGNED → PAYMENT_REVIEW com aprovação pendente e zera marcos acima do total', async () => {
    const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
    const seller = await createStaffUser(ctx, 'SELLER');
    const product = await ctx.prisma.product.create({
      data: { eventId: event.id, name: 'Produto Backfill', cashPriceCents: 100_000, deliverables: [] },
    });
    const now = new Date();
    const mkOrder = async (status: 'PAID' | 'CONTRACT_SIGNED' | 'FORM_FILLED') => {
      const customer = await createCustomer(ctx);
      return ctx.prisma.order.create({
        data: {
          eventId: event.id,
          customerId: customer.id,
          channel: 'SELLER',
          status,
          sellerId: seller.user.id,
          createdById: seller.user.id,
          subtotalCents: 100_000,
          totalCents: 100_000,
          closedAt: now,
          formFilledAt: now,
          paidAt: status === 'FORM_FILLED' ? null : now,
          contractSignedAt: status === 'CONTRACT_SIGNED' ? now : null,
          items: { create: { productId: product.id, condition: 'CASH', unitPriceCents: 100_000 } },
        },
      });
    };
    const paid = await mkOrder('PAID');
    const signed = await mkOrder('CONTRACT_SIGNED');
    const open = await mkOrder('FORM_FILLED');
    const low = await ctx.prisma.goalMilestone.create({
      data: { eventId: event.id, amountCents: 150_000, prize: 'Marco 1', reachedAt: now, reachedPaidCents: 200_000 },
    });

    const dry = await backfillPaymentReview(cli, { dryRun: true });
    expect(dry.orders.map((o) => o.status)).toEqual(['PAID', 'CONTRACT_SIGNED']);
    expect(dry).toMatchObject({ paidAfterCents: 0, milestonesReset: [{ amountCents: 150_000 }] });
    expect(dry.paidBeforeCents).toBeGreaterThanOrEqual(200_000);
    expect((await ctx.prisma.order.findUniqueOrThrow({ where: { id: paid.id } })).status).toBe('PAID');

    await backfillPaymentReview(cli, { dryRun: false });
    for (const id of [paid.id, signed.id]) {
      const order = await ctx.prisma.order.findUniqueOrThrow({ where: { id } });
      expect(order).toMatchObject({ status: 'PAYMENT_REVIEW', paidAt: null });
      const approvals = await ctx.prisma.paymentApproval.findMany({ where: { orderId: id } });
      expect(approvals).toHaveLength(1);
      expect(approvals[0]).toMatchObject({ status: 'PENDING', requestedById: seller.user.id, amountCents: 0 });
    }
    expect((await ctx.prisma.order.findUniqueOrThrow({ where: { id: signed.id } })).contractSignedAt).not.toBeNull();
    expect((await ctx.prisma.order.findUniqueOrThrow({ where: { id: open.id } })).status).toBe('FORM_FILLED');
    expect((await ctx.prisma.goalMilestone.findUniqueOrThrow({ where: { id: low.id } })).reachedAt).toBeNull();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'order.sent_to_payment_review' } })).toBe(2);

    const again = await backfillPaymentReview(cli, { dryRun: false });
    expect(again.orders).toHaveLength(0);
    expect(await ctx.prisma.paymentApproval.count()).toBe(2);
  });
});
