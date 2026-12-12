/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  closedOrder,
  newCustomer,
  pay,
  type SalesWorld,
  createSalesWorld,
} from '../orders/sales-fixtures.js';

/** Produto Beta (ilimitado em vagas). */
const PRICE = 50_000;

describe('aprovação de pagamento', () => {
  let w: SalesWorld;
  beforeAll(async () => {
    w = await createSalesWorld();
    // Meta aberta desde sempre: a data de hoje cai dentro da janela.
    await w.ctx.prisma.event.update({ where: { id: w.event.id }, data: { goalWindowStart: new Date('2020-01-01'), goalWindowEnd: new Date('2099-12-31') } });
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  const goalPaid = async (): Promise<number> => (await w.admin.client.get('/goal').expect(200)).body.paidCents;
  const mine = async (who: SalesWorld['anna']): Promise<number> => (await who.client.get('/sales/mine').expect(200)).body.paidCents;
  const quit = async (seller = w.anna, extra: Record<string, unknown> = {}) => {
    const order = await closedOrder(seller, (await newCustomer(w)).id, w.second.id);
    // Quem quita é o próprio vendedor: vai para a aprovação (o caixa iria direto para PAID).
    const res = await pay(w, seller, order.id as string, PRICE, { confirmDuplicate: true, ...extra });
    expect(res.status).toBe(201);
    const approval = await w.ctx.prisma.paymentApproval.findFirstOrThrow({ where: { orderId: order.id as string, status: 'PENDING' } });
    return { order, approval };
  };
  const decide = (who: SalesWorld['anna'], id: string, body: Record<string, unknown>) =>
    who.client.post(`/approvals/payments/${id}/decision`).send(body);

  it('caixa quita: PAID direto, sem aprovação, e já conta na meta e no vendido individual', async () => {
    const goal0 = await goalPaid();
    const anna0 = await mine(w.anna);
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    const res = await pay(w, w.cashier, order.id as string, PRICE, { confirmDuplicate: true });
    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({ status: 'PAID', sentToReview: false });
    expect(await w.ctx.prisma.paymentApproval.count({ where: { orderId: order.id as string } })).toBe(0);
    await vi.waitFor(async () => expect(await goalPaid()).toBe(goal0 + PRICE));
    expect(await mine(w.anna)).toBe(anna0 + PRICE);
  });

  it('quitar: PAYMENT_REVIEW + aprovação pendente; meta e vendido individual NÃO mudam; o líder aprova e passam a contar', async () => {
    const goal0 = await goalPaid();
    const anna0 = await mine(w.anna);
    const publish = vi.spyOn(w.ctx.realtime, 'publish');
    const { order, approval } = await quit();
    expect(approval).toMatchObject({ amountCents: PRICE, requestedById: w.anna.user.id });
    const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail).toMatchObject({ status: 'PAYMENT_REVIEW', paidAt: null, paidCents: PRICE, balanceCents: 0 });
    expect(detail.paymentApproval).toMatchObject({ id: approval.id, status: 'PENDING', amountCents: PRICE });
    expect(detail.paymentApproval.payments).toHaveLength(1);
    expect(detail.permissions).toMatchObject({ canDecidePayment: false, canRegisterPayment: false });
    expect((await w.leader.client.get(`/orders/${order.id}`).expect(200)).body.permissions.canDecidePayment).toBe(true);
    expect(publish.mock.calls.map((c) => c[0])).toContain('aprovacao:nova');
    expect(publish.mock.calls.map((c) => c[0])).not.toContain('venda:paga');
    expect(await goalPaid()).toBe(goal0);
    expect(await mine(w.anna)).toBe(anna0);
    // fila do líder e do admin
    const queue = (await w.leader.client.get('/approvals?kind=PAYMENT').expect(200)).body;
    expect(queue.items.some((i: { kind: string; request: { id: string } }) => i.kind === 'PAYMENT' && i.request.id === approval.id)).toBe(true);
    expect(queue.pendingCount).toBeGreaterThanOrEqual(1);

    const ok = await decide(w.leader, approval.id, { approve: true }).expect(200);
    expect(ok.body).toMatchObject({ status: 'APPROVED', decidedBy: { id: w.leader.user.id } });
    expect(publish.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['venda:paga', 'aprovacao:decidida']));
    publish.mockRestore();
    const after = await w.ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id as string } });
    expect(after.status).toBe('PAID');
    expect(after.paidAt).not.toBeNull();
    expect(await goalPaid()).toBe(goal0 + PRICE);
    expect(await mine(w.anna)).toBe(anna0 + PRICE);
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'payment.approved', entityId: approval.id } })).toBe(1);
    expect((await decide(w.leader, approval.id, { approve: true }).expect(409)).body.code).toBe('APPROVAL_ALREADY_DECIDED');
    const decided = (await w.admin.client.get('/approvals?status=DECIDED&kind=PAYMENT').expect(200)).body;
    expect(decided.items.some((i: { kind: string; request: { id: string } }) => i.request.id === approval.id)).toBe(true);
  });

  it('pedido devolvido para revisão com contrato assinado volta a CONTRACT_SIGNED ao aprovar', async () => {
    const { order, approval } = await quit();
    await w.ctx.prisma.order.update({ where: { id: order.id as string }, data: { contractSignedAt: new Date() } });
    await decide(w.admin, approval.id, { approve: true }).expect(200);
    const row = await w.ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id as string } });
    expect(row.status).toBe('CONTRACT_SIGNED');
    expect(row.paidAt).not.toBeNull();
  });

  it('recusa exige motivo, marca os pagamentos, devolve o saldo e o pedido volta para a fila; novo pagamento gera nova aprovação', async () => {
    const goal0 = await goalPaid();
    const { order, approval } = await quit(w.bruno);
    expect((await decide(w.leader, approval.id, { approve: false }).expect(422)).body.code).toBe('VALIDATION_ERROR');
    const publish = vi.spyOn(w.ctx.realtime, 'publish');
    const rejected = await decide(w.leader, approval.id, { approve: false, note: 'Comprovante ilegível' }).expect(200);
    expect(rejected.body).toMatchObject({ status: 'REJECTED', decisionNote: 'Comprovante ilegível' });
    expect(rejected.body.payments).toHaveLength(1);
    expect(rejected.body.payments[0].rejectedAt).not.toBeNull();
    const decidedCall = publish.mock.calls.find((c) => c[0] === 'aprovacao:decidida')!;
    expect((decidedCall[1] as { text: string }).text).toContain('Comprovante ilegível');
    publish.mockRestore();
    const row = await w.ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id as string } });
    expect(row.status).toBe('CLOSED');
    expect(row.paidAt).toBeNull();
    const detail = (await w.bruno.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail).toMatchObject({ paidCents: 0, balanceCents: PRICE });
    expect(detail.permissions.canRegisterPayment).toBe(true);
    expect((await w.cashier.client.get(`/orders/${order.id}`).expect(200)).body.permissions.canRegisterPayment).toBe(true);
    expect(detail.payments[0].rejectedAt).not.toBeNull();
    expect(detail.paymentApproval).toMatchObject({ id: approval.id, status: 'REJECTED' });
    expect(await goalPaid()).toBe(goal0);
    const queue = (await w.cashier.client.get('/orders?scope=CASHIER_QUEUE').expect(200)).body;
    expect(JSON.stringify(queue)).toContain(order.id);
    // pagamento recusado não conta como duplicado e novo pagamento gera nova aprovação
    const again = await pay(w, w.bruno, order.id as string, PRICE, { transactionId: 'TX-RECUSADO', confirmDuplicate: true });
    expect(again.status).toBe(201);
    expect(again.body.order).toMatchObject({ status: 'PAYMENT_REVIEW', sentToReview: true, paidCents: PRICE });
    expect(await w.ctx.prisma.paymentApproval.count({ where: { orderId: order.id as string } })).toBe(2);
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'payment.rejected', entityId: approval.id } })).toBe(1);
  });

  it('vendedor não decide o próprio pedido; líder de outro time recebe APPROVAL_OUT_OF_SCOPE', async () => {
    const { approval } = await quit(w.anna);
    await decide(w.anna, approval.id, { approve: true }).expect(403); // sem perfil de aprovador
    // líder quitando a própria venda: PAID direto (líder não precisa de aprovação)
    const leaderSale = await closedOrder(w.leader, (await newCustomer(w)).id, w.second.id);
    const direct = await pay(w, w.leader, leaderSale.id as string, 50_000, { confirmDuplicate: true });
    expect(direct.body.order).toMatchObject({ status: 'PAID', sentToReview: false });
    // venda do líder quitada pelo ADMIN vai para aprovação, e o líder não decide a própria
    const mineLeader = await closedOrder(w.leader, (await newCustomer(w)).id, w.second.id);
    await pay(w, w.admin, mineLeader.id as string, 50_000, { confirmDuplicate: true }).then((r) => expect(r.status).toBe(201));
    const own = await w.ctx.prisma.paymentApproval.findFirstOrThrow({ where: { orderId: mineLeader.id as string } });
    expect((await decide(w.leader, own.id, { approve: true }).expect(403)).body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    expect((await w.leader.client.get(`/orders/${mineLeader.id}`).expect(200)).body.permissions.canDecidePayment).toBe(false);
    // o admin pode aprovar o do líder
    await decide(w.admin, own.id, { approve: true }).expect(200);
    // pedido da Carla (sem líder): líder fora do time
    const { approval: carla } = await quit(w.carla);
    expect((await decide(w.leader, carla.id, { approve: true }).expect(403)).body.code).toBe('APPROVAL_OUT_OF_SCOPE');
    expect(JSON.stringify((await w.leader.client.get('/approvals').expect(200)).body)).not.toContain(carla.id);
    await decide(w.admin, carla.id, { approve: true }).expect(200);
  });

  it('pedido sem vendedor: só ADMIN decide', async () => {
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    await w.ctx.prisma.order.update({ where: { id: order.id as string }, data: { sellerId: null } });
    await pay(w, w.admin, order.id as string, 50_000, { confirmDuplicate: true }).then((r) => expect(r.status).toBe(201));
    const approval = await w.ctx.prisma.paymentApproval.findFirstOrThrow({ where: { orderId: order.id as string } });
    expect((await decide(w.leader, approval.id, { approve: true }).expect(403)).body.code).toBe('APPROVAL_OUT_OF_SCOPE');
    await decide(w.admin, approval.id, { approve: true }).expect(200);
  });

  it('cancelamento retira a aprovação pendente e a meta continua certa', async () => {
    const goal0 = await goalPaid();
    const { order, approval } = await quit();
    await w.leader.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'Desistência' }).expect(201);
    const row = await w.ctx.prisma.paymentApproval.findUniqueOrThrow({ where: { id: approval.id } });
    expect(row.status).toBe('WITHDRAWN');
    expect(row.decidedAt).not.toBeNull();
    expect((await decide(w.admin, approval.id, { approve: true }).expect(409)).body.code).toBe('APPROVAL_ALREADY_DECIDED');
    expect(await goalPaid()).toBe(goal0);
  });

  it('comprovantes: o líder do time e o admin abrem; líder de outro time não', async () => {
    const { order } = await quit();
    const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
    const url = detail.payments[0].receiptUrl.replace(/^\/api\/v1/, '');
    await w.leader.client.get(url).expect(200);
    await w.admin.client.get(url).expect(200);
    await w.carla.client.get(url).expect(404);
  });
});
