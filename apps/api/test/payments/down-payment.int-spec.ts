/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  approvePayment,
  closedOrder,
  createSalesWorld,
  newCustomer,
  pay as payRaw,
  type SalesWorld,
} from '../orders/sales-fixtures.js';

const pay = (...args: Parameters<typeof payRaw>) => ({
  expect: async (status: number) => {
    const res = await payRaw(...args);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res;
  },
});

describe('entrada e parcelas do saldo', () => {
  let w: SalesWorld;
  beforeAll(async () => {
    w = await createSalesWorld();
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  const plan = { balanceInstallments: 10, balanceNote: 'boleto mensal' };
  const goalPaid = async (): Promise<number> => (await w.admin.client.get('/goal').expect(200)).body.paidCents;
  const fresh = async (seller = w.anna) => closedOrder(seller, (await newCustomer(w)).id, w.second.id);
  const detail = async (id: string) => (await w.admin.client.get(`/orders/${id}`).expect(200)).body;

  it('entrada pela vendedora: PAYMENT_REVIEW, aprovação com plano; a meta só muda ao aprovar e conta o TOTAL', async () => {
    const order = await fresh();
    const before = await goalPaid();
    const res = await pay(w, w.anna, order.id, 30_000, { downPayment: plan }).expect(201);
    expect(res.body.order).toMatchObject({ status: 'PAYMENT_REVIEW', sentToReview: true, downPayment: true, paidCents: 30_000 });
    expect(await goalPaid()).toBe(before);
    const d = await detail(order.id);
    expect(d.balancePlan).toMatchObject({ downPaymentCents: 30_000, balanceInstallments: 10, balanceNote: 'boleto mensal' });
    expect(d.paymentApproval.amountCents).toBe(30_000);
    expect(d.paymentApproval.downPayment).toEqual({
      totalCents: order.totalCents,
      balanceCents: order.totalCents - 30_000,
      balanceInstallments: 10,
      balanceNote: 'boleto mensal',
    });
    const list = await w.admin.client.get('/approvals?status=PENDING').expect(200);
    const item = list.body.items.find((i: { kind: string; request: { orderId: string } }) => i.kind === 'PAYMENT' && i.request.orderId === order.id);
    expect(item.request.downPayment.balanceCents).toBe(order.totalCents - 30_000);
    await approvePayment(w, order.id);
    expect(await goalPaid()).toBe(before + order.totalCents);
    expect((await detail(order.id)).status).toBe('PAID');
  });

  it('entrada pelo caixa: PAID direto; valor que quita → 422', async () => {
    const order = await fresh();
    const before = await goalPaid();
    const quitar = await pay(w, w.cashier, order.id, order.totalCents, { downPayment: plan }).expect(422);
    expect(quitar.body.code).toBe('VALIDATION_ERROR');
    expect(quitar.body.message).toBe('Este valor quita o pedido; não é entrada.');
    const res = await pay(w, w.cashier, order.id, 20_000, { downPayment: plan }).expect(201);
    expect(res.body.order).toMatchObject({ status: 'PAID', sentToReview: false, downPayment: true });
    expect(await goalPaid()).toBe(before + order.totalCents);
    expect(await w.ctx.prisma.paymentApproval.count({ where: { orderId: order.id } })).toBe(0);
  });

  it('confirmar a entrada depois: vendedora vai para aprovação; líder fica PAID; outro vendedor não confirma', async () => {
    const o1 = await fresh(w.anna);
    await pay(w, w.anna, o1.id, 10_000).expect(201);
    expect((await w.anna.client.get(`/orders/${o1.id}`).expect(200)).body.permissions.canConfirmDownPayment).toBe(true);
    await w.carla.client.post(`/orders/${o1.id}/down-payment`).send(plan).expect(404);
    await w.anna.client.post(`/orders/${o1.id}/down-payment`).send({ balanceInstallments: 0 }).expect(422);
    const done = await w.anna.client.post(`/orders/${o1.id}/down-payment`).send(plan).expect(200);
    expect(done.body.status).toBe('PAYMENT_REVIEW');
    expect(done.body.balancePlan.downPaymentCents).toBe(10_000);
    expect(done.body.permissions.canConfirmDownPayment).toBe(false);
    await w.anna.client.post(`/orders/${o1.id}/down-payment`).send(plan).expect(409);
    const audit = await w.ctx.prisma.auditLog.count({ where: { action: 'order.down_payment_confirmed', entityId: o1.id } });
    expect(audit).toBe(1);

    const o2 = await fresh(w.bruno);
    await pay(w, w.bruno, o2.id, 15_000).expect(201);
    const lead = await w.leader.client.post(`/orders/${o2.id}/down-payment`).send(plan).expect(200);
    expect(lead.body.status).toBe('PAID');
    expect(lead.body.balanceCents).toBe(o2.totalCents - 15_000);

    const nopay = await fresh();
    await w.anna.client.post(`/orders/${nopay.id}/down-payment`).send(plan).expect(409);
  });

  it('parcela seguinte em pedido PAID abate o saldo sem mudar status nem meta; acima do saldo → 422', async () => {
    const order = await fresh();
    await pay(w, w.cashier, order.id, 21_000, { downPayment: plan }).expect(201);
    const before = await goalPaid();
    const d0 = await detail(order.id);
    expect(d0.permissions.canRegisterPayment).toBe(true);
    const res = await pay(w, w.anna, order.id, 9_000).expect(201);
    expect(res.body.order).toMatchObject({ status: 'PAID', sentToReview: false, downPayment: false, paidCents: 30_000 });
    expect(await goalPaid()).toBe(before);
    expect(await w.ctx.prisma.paymentApproval.count({ where: { orderId: order.id } })).toBe(0);
    // Financeiro: o saldo das vendas com entrada aparece como "a receber".
    const totals = (await w.admin.client.get('/payments').expect(200)).body.totals;
    expect(totals.balanceReceivableCents).toBeGreaterThanOrEqual(order.totalCents - 30_000);
    expect(totals.balanceReceivableOrders).toBeGreaterThanOrEqual(1);
    await pay(w, w.bruno, order.id, 1_000).expect(404);
    const over = await pay(w, w.cashier, order.id, order.totalCents, { confirmDuplicate: true }).expect(422);
    expect(over.body.code).toBe('VALIDATION_ERROR');
    const rest = order.totalCents - 30_000;
    await pay(w, w.cashier, order.id, rest, { confirmDuplicate: true }).expect(201);
    const d1 = await detail(order.id);
    expect(d1).toMatchObject({ status: 'PAID', balanceCents: 0 });
    expect(d1.permissions.canRegisterPayment).toBe(false);
    // pedido pago sem plano continua não aceitando pagamento
    const plain = await fresh();
    await pay(w, w.cashier, plain.id, plain.totalCents).expect(201);
    await pay(w, w.cashier, plain.id, 1_000).expect(409);
  });

  it('recusar a aprovação da entrada apaga o plano e devolve o pedido a aguardar pagamento', async () => {
    const order = await fresh();
    await pay(w, w.anna, order.id, 25_000, { downPayment: plan }).expect(201);
    const approval = await w.ctx.prisma.paymentApproval.findFirstOrThrow({ where: { orderId: order.id, status: 'PENDING' } });
    const res = await w.admin.client.post(`/approvals/payments/${approval.id}/decision`).send({ approve: false, note: 'comprovante ilegível' }).expect(200);
    expect(res.body.downPayment).toBeNull();
    const row = await w.ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row).toMatchObject({
      status: 'CLOSED',
      downPaymentCents: null,
      balanceInstallments: null,
      balanceNote: null,
      balancePlanConfirmedAt: null,
    });
    expect((await detail(order.id)).balancePlan).toBeNull();
  });

  it('upgrade de ingresso roda quando o caixa paga direto', async () => {
    const silver = await w.ctx.prisma.ticketCategory.create({ data: { eventId: w.event.id, name: 'SILVER', nameKey: 'silver' } });
    const gold = await w.ctx.prisma.ticketCategory.create({ data: { eventId: w.event.id, name: 'GOLD', nameKey: 'gold' } });
    const up = await w.ctx.prisma.product.create({
      data: { eventId: w.event.id, name: 'Upgrade SILVER → GOLD', cashPriceCents: 40_000, sortOrder: 9 },
    });
    const customer = await newCustomer(w);
    const ticket = await w.ctx.prisma.ticket.create({
      data: { eventId: w.event.id, customerId: customer.id, source: 'SPREADSHEET', categoryId: silver.id },
    });
    const order = await closedOrder(w.anna, customer.id, up.id);
    await pay(w, w.cashier, order.id, order.totalCents).expect(201);
    const after = await w.ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.categoryId).toBe(gold.id);
  });
});
