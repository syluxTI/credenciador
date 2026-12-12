/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DomainEvents } from '../../src/core/domain-events/domain-events.service.js';
import {
  CASH_PRICE,
  closedOrder,
  createReceipt,
  createSalesWorld,
  newCustomer,
  openOrder,
  paidOrder,
  pay,
  type SalesWorld,
} from '../orders/sales-fixtures.js';

describe('aprovações: desconto e cancelamento', () => {
  let w: SalesWorld;
  beforeAll(async () => {
    w = await createSalesWorld();
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  const openOne = async (seller = w.anna) =>
    openOrder(seller, (await newCustomer(w)).id, [{ productId: w.product.id, condition: 'CASH' }]);

  it('desconto: vendedor pede, fechar fica bloqueado, líder do time aprova e o total é recalculado', async () => {
    const order = await openOne();
    const publish = vi.spyOn(w.ctx.realtime, 'publish');
    const req = await w.anna.client.post(`/orders/${order.id}/discount-requests`).send({ percentBps: 500, reason: 'Cliente antigo' }).expect(201);
    expect(req.body).toMatchObject({ status: 'PENDING', percentBps: 500, fromCents: CASH_PRICE, toCents: CASH_PRICE * 0.95, orderNumber: order.number });
    expect(publish.mock.calls.some((call) => call[0] === 'aprovacao:nova')).toBe(true);
    publish.mockRestore();
    // um pendente por pedido; fechar bloqueado
    expect((await w.anna.client.post(`/orders/${order.id}/discount-requests`).send({ percentBps: 300, reason: 'Outro' }).expect(409)).body.code).toBe('APPROVAL_PENDING');
    expect((await w.anna.client.post(`/orders/${order.id}/close`).expect(409)).body.code).toBe('DISCOUNT_PENDING');
    // vendedor não aprova; líder de outro time não decide; líder do time decide
    await w.anna.client.post(`/approvals/discounts/${req.body.id}/decision`).send({ approve: true }).expect(403);
    await w.bruno.client.get('/approvals').expect(403);
    const queue = await w.leader.client.get('/approvals').expect(200);
    expect(queue.body.pendingCount).toBeGreaterThanOrEqual(1);
    expect(queue.body.teamLabel).toMatch(/^Time Lidia · \d+ pedidos?$/);
    expect(queue.body.items.some((i: { kind: string; request: { id: string } }) => i.kind === 'DISCOUNT' && i.request.id === req.body.id)).toBe(true);
    const approved = await w.leader.client.post(`/approvals/discounts/${req.body.id}/decision`).send({ approve: true, note: 'Ok' }).expect(200);
    expect(approved.body).toMatchObject({ status: 'APPROVED', decidedBy: { id: w.leader.user.id } });
    const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail).toMatchObject({ discountBps: 500, totalCents: CASH_PRICE * 0.95, subtotalCents: CASH_PRICE });
    expect(detail.discountApprovedBy.id).toBe(w.leader.user.id);
    await w.leader.client.post(`/approvals/discounts/${req.body.id}/decision`).send({ approve: false }).expect(409);
    // alterar itens zera o desconto
    const edited = await w.anna.client.put(`/orders/${order.id}/items`).send({ items: [{ productId: w.second.id, condition: 'CASH' }] }).expect(200);
    expect(edited.body).toMatchObject({ discountBps: 0, totalCents: 50_000, discountApprovedBy: null });
    // e agora fecha pelo total
    const closed = await w.anna.client.post(`/orders/${order.id}/close`).expect(200);
    expect(closed.body.totalCents).toBe(50_000);
  });

  it('desconto recusado mantém o preço; retirar libera novo pedido; líder fora do time não decide', async () => {
    const order = await openOne(w.carla);
    const req = await w.carla.client.post(`/orders/${order.id}/discount-requests`).send({ percentBps: 1000, reason: 'Negociação' }).expect(201);
    const outOfScope = await w.leader.client.post(`/approvals/discounts/${req.body.id}/decision`).send({ approve: true }).expect(403);
    expect(outOfScope.body.code).toBe('APPROVAL_OUT_OF_SCOPE');
    const other = await w.carla.client.post(`/discount-requests/${req.body.id}/withdraw`).expect(200);
    expect(other.body.status).toBe('WITHDRAWN');
    await w.anna.client.post(`/discount-requests/${req.body.id}/withdraw`).expect(404);
    const again = await w.carla.client.post(`/orders/${order.id}/discount-requests`).send({ percentBps: 1000, reason: 'De novo' }).expect(201);
    const rejected = await w.admin.client.post(`/approvals/discounts/${again.body.id}/decision`).send({ approve: false, note: 'Sem margem' }).expect(200);
    expect(rejected.body.status).toBe('REJECTED');
    expect((await w.carla.client.get(`/orders/${order.id}`).expect(200)).body.totalCents).toBe(CASH_PRICE);
    const decided = await w.admin.client.get('/approvals?status=DECIDED').expect(200);
    expect(decided.body.teamLabel).toBeNull();
    expect(decided.body.items.length).toBeGreaterThanOrEqual(1);
  });

  it('ninguém aprova o próprio pedido (líder que pediu desconto)', async () => {
    const order = await openOrder(w.leader, (await newCustomer(w)).id, [{ productId: w.product.id, condition: 'CASH' }]);
    const req = await w.leader.client.post(`/orders/${order.id}/discount-requests`).send({ percentBps: 200, reason: 'Teste' }).expect(201);
    const self = await w.leader.client.post(`/approvals/discounts/${req.body.id}/decision`).send({ approve: true }).expect(403);
    expect(self.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    await w.admin.client.post(`/approvals/discounts/${req.body.id}/decision`).send({ approve: true }).expect(200);
  });

  it('cancelamento total de pedido pago: aprovado pelo líder, vira CANCELED, sai da meta e avisa', async () => {
    const order = await paidOrder(w, w.anna, (await newCustomer(w)).id);
    const domain = w.ctx.app.get(DomainEvents);
    const goal: unknown[] = [];
    const off = domain.on('goal.changed', (p) => void goal.push(p));
    const req = await w.anna.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'Cliente desistiu' }).expect(201);
    expect(req.body).toMatchObject({ status: 'PENDING', kind: 'TOTAL', refundReceiptUrl: null });
    expect((await w.anna.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'Repetido' }).expect(409)).body.code).toBe('APPROVAL_PENDING');
    await w.anna.client.post(`/approvals/cancellations/${req.body.id}/decision`).send({ approve: true }).expect(403);
    const done = await w.leader.client.post(`/approvals/cancellations/${req.body.id}/decision`).send({ approve: true }).expect(200);
    expect(done.body.status).toBe('APPROVED');
    const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail).toMatchObject({ status: 'CANCELED', cancelReason: 'Cliente desistiu' });
    expect(detail.payments).toHaveLength(1); // nada é apagado
    await vi.waitFor(() => expect(goal.length).toBeGreaterThan(0));
    off();
    const notices = await w.ctx.prisma.notice.findMany({ where: { kind: 'ORDER_CANCELED' } });
    expect(notices.some((n) => n.body === `Pedido ${order.number} cancelado. A meta foi atualizada.`)).toBe(true);
    // a vaga volta: o pedido cancelado deixa de contar
    const products = await w.anna.client.get('/products').expect(200);
    const alfa = products.body.items.find((p: { id: string }) => p.id === w.product.id);
    expect(alfa.seatsRemaining).toBe(alfa.seats - (await w.ctx.prisma.orderItem.count({ where: { productId: w.product.id, order: { status: { in: ['CLOSED', 'FORM_FILLED', 'PAID', 'CONTRACT_SIGNED'] } } } })));
    // cancelado não aceita novo pedido de cancelamento
    expect((await w.anna.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'De novo' }).expect(409)).body.code).toBe('ORDER_INVALID_STATE');
  });

  it('admin cancela direto: o pedido de cancelamento já nasce aprovado e o pedido vira CANCELED', async () => {
    const order = await paidOrder(w, w.anna, (await newCustomer(w)).id);
    expect((await w.admin.client.get(`/orders/${order.id}`).expect(200)).body.permissions.canCancelDirectly).toBe(true);
    expect((await w.anna.client.get(`/orders/${order.id}`).expect(200)).body.permissions.canCancelDirectly).toBe(false);
    const req = await w.admin.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'Venda duplicada' }).expect(201);
    expect(req.body).toMatchObject({ status: 'APPROVED', kind: 'TOTAL' });
    expect((await w.anna.client.get(`/orders/${order.id}`).expect(200)).body).toMatchObject({ status: 'CANCELED', cancelReason: 'Venda duplicada' });
    const audit = await w.ctx.prisma.auditLog.findMany({ where: { entityId: req.body.id }, orderBy: { occurredAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['cancellation.requested', 'cancellation.approved']);
    expect(audit[1]?.actorUserId).toBe(w.admin.user.id);
    // não entra na fila de aprovações
    const queue = (await w.leader.client.get('/approvals').expect(200)).body;
    expect(JSON.stringify(queue)).not.toContain(req.body.id);
  });

  it('líder cancela direto os pedidos do time; vendedor fora do time não é alcançado', async () => {
    const order = await closedOrder(w.bruno, (await newCustomer(w)).id, w.second.id);
    expect((await w.leader.client.get(`/orders/${order.id}`).expect(200)).body.permissions.canCancelDirectly).toBe(true);
    const req = await w.leader.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'Cliente desistiu' }).expect(201);
    expect(req.body.status).toBe('APPROVED');
    expect((await w.bruno.client.get(`/orders/${order.id}`).expect(200)).body.status).toBe('CANCELED');
    const outside = await closedOrder(w.carla, (await newCustomer(w)).id, w.second.id);
    await w.leader.client.post(`/orders/${outside.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'Fora do time' }).expect(404);
  });

  it('cancelamento parcial desconta o estorno; comprovante do estorno só pelo caixa/admin', async () => {
    const order = await paidOrder(w, w.bruno, (await newCustomer(w)).id);
    expect((await w.bruno.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'PARTIAL', reason: 'Ajuste' }).expect(422)).body.code).toBe('VALIDATION_ERROR');
    expect((await w.bruno.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'PARTIAL', reason: 'Ajuste', refundCents: CASH_PRICE + 1 }).expect(422)).body.code).toBe('VALIDATION_ERROR');
    const req = await w.bruno.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'PARTIAL', reason: 'Ajuste', refundCents: 20_000 }).expect(201);
    await w.admin.client.post(`/approvals/cancellations/${req.body.id}/decision`).send({ approve: true }).expect(200);
    const detail = (await w.bruno.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail).toMatchObject({ status: 'PAID', refundedCents: 20_000, totalCents: CASH_PRICE });
    const receipt = await createReceipt(w, w.cashier, 'REFUND_RECEIPT');
    await w.bruno.client.post(`/cancellation-requests/${req.body.id}/refund-receipt`).send({ fileId: receipt }).expect(403);
    const attached = await w.cashier.client.post(`/cancellation-requests/${req.body.id}/refund-receipt`).send({ fileId: receipt }).expect(200);
    expect(attached.body.refundReceiptUrl).toMatch(/^\/api\/v1\/files\//);
    const second = await createReceipt(w, w.cashier, 'REFUND_RECEIPT');
    expect((await w.cashier.client.post(`/cancellation-requests/${req.body.id}/refund-receipt`).send({ fileId: second }).expect(409)).body.code).toBe('CONFLICT');
  });

  it('estorno parcial que quita o saldo de pedido com pagamento parcial vai para a aprovação do pagamento', async () => {
    const order = await closedOrder(w.bruno, (await newCustomer(w)).id, w.product.id);
    await pay(w, w.cashier, order.id as string, 80_000, { confirmDuplicate: true }).then((r) => expect(r.status).toBe(201));
    const req = await w.bruno.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'PARTIAL', reason: 'Ajuste', refundCents: 20_000 }).expect(201);
    await w.admin.client.post(`/approvals/cancellations/${req.body.id}/decision`).send({ approve: true }).expect(200);
    const detail = (await w.bruno.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail).toMatchObject({ status: 'PAYMENT_REVIEW', refundedCents: 20_000, paymentApproval: { status: 'PENDING' } });
  });

  it('cancelamento recusado ou retirado mantém o pedido; troca cancela o pedido', async () => {
    const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
    const r1 = await w.anna.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'EXCHANGE', reason: 'Quer outro produto' }).expect(201);
    expect((await w.anna.client.post(`/cancellation-requests/${r1.body.id}/withdraw`).expect(200)).body.status).toBe('WITHDRAWN');
    const r2 = await w.anna.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'TOTAL', reason: 'Dúvida' }).expect(201);
    await w.leader.client.post(`/approvals/cancellations/${r2.body.id}/decision`).send({ approve: false }).expect(200);
    expect((await w.anna.client.get(`/orders/${order.id}`).expect(200)).body.status).toBe('CLOSED');
    const r3 = await w.anna.client.post(`/orders/${order.id}/cancellation-requests`).send({ kind: 'EXCHANGE', reason: 'Trocou' }).expect(201);
    await w.admin.client.post(`/approvals/cancellations/${r3.body.id}/decision`).send({ approve: true }).expect(200);
    expect((await w.anna.client.get(`/orders/${order.id}`).expect(200)).body.status).toBe('CANCELED');
  });

  it('desconto com sócio: aprovação aplica o desconto sobre subtotal + acréscimo (e a prévia do pedido também)', async () => {
    const order = await openOne();
    await w.anna.client.put(`/orders/${order.id}/partner`).send({ includesPartner: true }).expect(200);
    const req = await w.anna.client.post(`/orders/${order.id}/discount-requests`).send({ percentBps: 1000, reason: 'Sócio e volume' }).expect(201);
    expect(req.body).toMatchObject({ fromCents: 130_000, toCents: 117_000 });
    await w.leader.client.post(`/approvals/discounts/${req.body.id}/decision`).send({ approve: true }).expect(200);
    const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(detail).toMatchObject({ subtotalCents: CASH_PRICE, partnerSurchargeCents: 30_000, discountBps: 1000, totalCents: 117_000 });
    // marcar/desmarcar o sócio depois do desconto mantém o desconto
    const off = (await w.anna.client.put(`/orders/${order.id}/partner`).send({ includesPartner: false }).expect(200)).body;
    expect(off).toMatchObject({ totalCents: 90_000, discountBps: 1000 });
  });
});
