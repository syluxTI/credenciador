/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { InvoiceExportService } from '../../src/modules/payments/invoice-export.service.js';
import { DomainEvents } from '../../src/core/domain-events/domain-events.service.js';
import {
  approvePayment,
  closedOrder,
  createReceipt,
  createSalesWorld,
  newCustomer,
  pay,
  type SalesWorld,
} from '../orders/sales-fixtures.js';

describe('pagamentos, comprovante e conferência', () => {
  let w: SalesWorld;
  beforeAll(async () => {
    w = await createSalesWorld();
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  const fresh = async (seller = w.anna, productId = w.second.id) => closedOrder(seller, (await newCustomer(w)).id, productId);

  it('pagamento SEM comprovante é recusado (RECEIPT_REQUIRED) e nada é gravado', async () => {
    const order = await fresh();
    const res = await w.cashier.client
      .post(`/orders/${order.id}/payments`)
      .send({ method: 'PIX', amountCents: order.totalCents, clientRequestId: randomUUID() })
      .expect(422);
    expect(res.body.code).toBe('RECEIPT_REQUIRED');
    expect(await w.ctx.prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
    const detail = await w.cashier.client.get(`/orders/${order.id}`).expect(200);
    expect(detail.body.status).toBe('CLOSED');
  });

  it('comprovante de outra pessoa, de outra finalidade ou inexistente é inválido', async () => {
    const order = await fresh();
    const others = await createReceipt(w, w.anna);
    const wrongPurpose = await createReceipt(w, w.cashier, 'REFUND_RECEIPT');
    for (const receiptFileId of [others, wrongPurpose, randomUUID()]) {
      const res = await pay(w, w.cashier, order.id, order.totalCents, { receiptFileId }).then((r) => r);
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('RECEIPT_INVALID');
    }
  });

  it('quita o pedido: PAYMENT_REVIEW + aprovação pendente, sem venda:paga nem aviso de venda; a aprovação gera a venda', async () => {
    const order = await fresh();
    const publish = vi.spyOn(w.ctx.realtime, 'publish');
    const domain = w.ctx.app.get(DomainEvents);
    const paidEvents: unknown[] = [];
    const off = domain.on('sale.paid', (p) => void paidEvents.push(p));
    // Quem quita é a vendedora: vai para a aprovação (caixa e líder iriam direto para PAID).
    const res = await pay(w, w.anna, order.id, order.totalCents, { method: 'CREDIT', installments: 3, confirmDuplicate: true, acquirer: 'Maquininha X', payerDocument: '529.982.247-25' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      replayed: false,
      order: { status: 'PAYMENT_REVIEW', paidCents: order.totalCents, sentToReview: true },
      payment: { method: 'CREDIT', installments: 3, payerDocumentMasked: '***.982.247-**', reconciliation: 'REGISTERED', rejectedAt: null },
    });
    expect(res.body.payment.receiptUrl).toMatch(/^\/api\/v1\/files\//);
    expect(JSON.stringify(res.body)).not.toContain('52998224725');
    const row = await w.ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.status).toBe('PAYMENT_REVIEW');
    expect(row.paidAt).toBeNull();
    const names = publish.mock.calls.map((call) => call[0]);
    expect(names).toContain('pedido:atualizado');
    expect(names).toContain('aprovacao:nova');
    expect(names).not.toContain('venda:paga');
    expect(paidEvents).toEqual([]);
    expect(await w.ctx.prisma.notice.count({ where: { kind: 'SALE', metadata: { path: ['orderId'], equals: order.id } } })).toBe(0);
    // aprovar: agora sim a venda acontece
    await approvePayment(w, order.id as string);
    await vi.waitFor(() => expect(paidEvents).toEqual([{ eventId: w.event.id, orderId: order.id }]));
    off();
    expect(publish.mock.calls.map((call) => call[0])).toContain('venda:paga');
    const sale = publish.mock.calls.find((call) => call[0] === 'venda:paga')!;
    expect((sale[1] as { text: string }).text).toBe('Anna V. vendeu um Produto Beta');
    const notice = await w.ctx.prisma.notice.findFirstOrThrow({ where: { kind: 'SALE', metadata: { path: ['orderId'], equals: order.id } } });
    expect(notice.body).toBe('Anna V. vendeu um Produto Beta');
    publish.mockRestore();
    // pagar de novo um pedido pago é recusado
    const again = await pay(w, w.cashier, order.id, 100);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ORDER_INVALID_STATE');
  });

  it('pagamento parcial soma até quitar; valor acima do saldo é recusado', async () => {
    const order = await fresh();
    const half = Math.floor(order.totalCents / 2);
    const first = await pay(w, w.anna, order.id, half, { confirmDuplicate: true });
    expect(first.status).toBe(201);
    expect(first.body.order).toMatchObject({ status: 'CLOSED', sentToReview: false, paidCents: half });
    const over = await pay(w, w.anna, order.id, order.totalCents);
    expect(over.status).toBe(422);
    const rest = await pay(w, w.anna, order.id, order.totalCents - half, { method: 'TRANSFER', confirmDuplicate: true });
    expect(rest.body.order).toMatchObject({ status: 'PAYMENT_REVIEW', sentToReview: true, paidCents: order.totalCents });
  });

  it('IDEMPOTÊNCIA da fila offline: mesmo clientRequestId devolve 200 replayed e não duplica', async () => {
    const order = await fresh();
    const receiptFileId = await createReceipt(w, w.cashier);
    const clientRequestId = randomUUID();
    const body = { method: 'PIX', amountCents: order.totalCents, clientRequestId, receiptFileId };
    const first = await w.cashier.client.post(`/orders/${order.id}/payments`).send(body).expect(201);
    const second = await w.cashier.client.post(`/orders/${order.id}/payments`).send(body).expect(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.payment.id).toBe(first.body.payment.id);
    expect(await w.ctx.prisma.payment.count({ where: { orderId: order.id } })).toBe(1);
    // reenvio simultâneo também não duplica
    const other = await fresh();
    const receipt2 = await createReceipt(w, w.cashier);
    const body2 = { method: 'PIX', amountCents: other.totalCents, clientRequestId: randomUUID(), receiptFileId: receipt2, confirmDuplicate: true };
    const [r1, r2] = await Promise.all([
      w.cashier.client.post(`/orders/${other.id}/payments`).send(body2),
      w.cashier.client.post(`/orders/${other.id}/payments`).send(body2),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    expect(await w.ctx.prisma.payment.count({ where: { orderId: other.id } })).toBe(1);
    // o mesmo identificador em outro pedido é conflito
    const third = await fresh();
    const clash = await w.cashier.client.post(`/orders/${third.id}/payments`).send(body).expect(409);
    expect(clash.body.code).toBe('CONFLICT');
  });

  it('duplicidade: mesmo ID de transação alerta; confirmDuplicate grava e audita', async () => {
    const a = await fresh();
    const b = await fresh();
    await pay(w, w.cashier, a.id, 10_000, { transactionId: 'E2E-ABC-123' }).then((r) => expect(r.status).toBe(201));
    const alert = await pay(w, w.cashier, b.id, 11_000, { transactionId: 'e2e-abc-123' });
    expect(alert.status).toBe(409);
    expect(alert.body.code).toBe('PAYMENT_POSSIBLE_DUPLICATE');
    expect(alert.body.meta.matches[0]).toMatchObject({ reason: 'TRANSACTION_ID', orderNumber: a.number, amountCents: 10_000 });
    const confirmed = await pay(w, w.cashier, b.id, 11_000, { transactionId: 'e2e-abc-123', confirmDuplicate: true });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.payment.duplicateConfirmed).toBe(true);
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'payment.duplicate_confirmed', entityId: confirmed.body.payment.id } })).toBe(1);
  });

  it('duplicidade por valor e forma em ±10 min em outro pedido', async () => {
    const a = await fresh();
    const b = await fresh();
    await pay(w, w.cashier, a.id, 12_345, { method: 'DEBIT' }).then((r) => expect(r.status).toBe(201));
    const alert = await pay(w, w.cashier, b.id, 12_345, { method: 'DEBIT' });
    expect(alert.body.code).toBe('PAYMENT_POSSIBLE_DUPLICATE');
    expect(alert.body.meta.matches[0].reason).toBe('AMOUNT_AND_TIME');
    const other = await pay(w, w.cashier, b.id, 12_345, { method: 'PIX' });
    expect(other.status).toBe(201);
  });

  it('escopo: vendedor só paga os próprios; outro time recebe 404; líder do time e caixa podem', async () => {
    const order = await fresh(w.anna);
    expect((await pay(w, w.carla, order.id, 1000)).status).toBe(404);
    expect((await pay(w, w.anna, order.id, 1000)).status).toBe(201);
    expect((await pay(w, w.leader, order.id, 1000)).status).toBe(201);
    expect((await pay(w, w.cashier, order.id, 1000)).status).toBe(201);
    // pedido aberto não aceita pagamento
    const open = await w.anna.client.post('/orders').send({ customerId: (await newCustomer(w)).id, items: [{ productId: w.second.id, condition: 'CASH' }] }).expect(201);
    expect((await pay(w, w.anna, open.body.id, 1000)).status).toBe(409);
  });

  it('conferência: lista só caixa/admin; reconciliar só admin; divergente exige nota', async () => {
    const order = await fresh();
    const paid = await pay(w, w.cashier, order.id, order.totalCents, { transactionId: 'NSU-CONF-1', confirmDuplicate: true });
    const id = paid.body.payment.id;
    await w.anna.client.get('/payments').expect(403);
    await w.cashier.client.post(`/payments/${id}/reconcile`).send({ status: 'CHECKED' }).expect(403);
    const list = await w.cashier.client.get('/payments?search=NSU-CONF-1').expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ order: { number: order.number, sellerDisplayName: 'Anna V.' } });
    expect(list.body.totals.registeredCount).toBe(1);
    await w.admin.client.post(`/payments/${id}/reconcile`).send({ status: 'DIVERGENT' }).expect(422);
    const divergent = await w.admin.client.post(`/payments/${id}/reconcile`).send({ status: 'DIVERGENT', note: 'Valor diferente no extrato' }).expect(200);
    expect(divergent.body).toMatchObject({ reconciliation: 'DIVERGENT', reconciliationNote: 'Valor diferente no extrato', reconciledBy: { id: w.admin.user.id } });
    const checked = await w.admin.client.post(`/payments/${id}/reconcile`).send({ status: 'CHECKED' }).expect(200);
    expect(checked.body.reconciliation).toBe('CHECKED');
    const filtered = await w.admin.client.get('/payments?reconciliation=CHECKED&method=PIX').expect(200);
    expect(filtered.body.items.every((p: { reconciliation: string }) => p.reconciliation === 'CHECKED')).toBe(true);
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'payment.reconciled', entityId: id } })).toBe(2);
  });

  it('exportação NF: uma linha por pedido pago com 80% produto e 20% serviço', async () => {
    const order = await fresh();
    await pay(w, w.cashier, order.id, order.totalCents, { confirmDuplicate: true }); // caixa: PAID direto
    const csv = await w.ctx.app.get(InvoiceExportService).csv('ALL');
    const lines = csv.content.replace(String.fromCharCode(0xfeff), '').trim().split('\r\n');
    const row = lines.find((line) => line.startsWith(`${order.number};`))!;
    const cells = row.split(';');
    expect(cells[7]).toBe(String(order.totalCents));
    expect(cells[8]).toBe(String(order.totalCents * 0.8));
    expect(cells[9]).toBe(String(order.totalCents * 0.2));
    expect(lines[0]).toContain('servico_iss_20_centavos');
  });
});
