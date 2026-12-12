/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CASH_PRICE,
  closedOrder,
  createSalesWorld,
  INSTALLMENT_PRICE,
  newCustomer,
  openOrder,
  paidOrder,
  pay,
  type SalesWorld,
} from './sales-fixtures.js';
import { generateCpf } from '../../src/cli/document-generator.js';

describe('pedidos, tag e bloqueio de segundo vendedor', () => {
  let w: SalesWorld;
  beforeAll(async () => {
    w = await createSalesWorld();
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  it('o preço vem do cardápio: valor enviado pelo cliente é ignorado; parcelado usa o preço parcelado', async () => {
    const customer = await newCustomer(w);
    const res = await w.anna.client
      .post('/orders')
      .send({
        customerId: customer.id,
        items: [
          { productId: w.product.id, condition: 'CASH', unitPriceCents: 1 },
          { productId: w.product.id, condition: 'INSTALLMENTS' },
        ],
      })
      .expect(201);
    expect(res.body).toMatchObject({
      status: 'OPEN',
      channel: 'SELLER',
      seller: null,
      subtotalCents: CASH_PRICE + INSTALLMENT_PRICE,
      totalCents: CASH_PRICE + INSTALLMENT_PRICE,
      formUrl: null,
    });
    expect(res.body.items.map((i: { unitPriceCents: number }) => i.unitPriceCents)).toEqual([CASH_PRICE, INSTALLMENT_PRICE]);
    expect(res.body.itemsLabel).toBe('Produto Alfa à vista, Produto Alfa parcelado');
    expect(res.body.permissions).toMatchObject({ canClose: true, canEditItems: true, canRegisterPayment: false });
    // produto sem condição parcelada
    const bad = await w.anna.client.post('/orders').send({ customerId: customer.id, items: [{ productId: w.second.id, condition: 'INSTALLMENTS' }] }).expect(422);
    expect(bad.body.code).toBe('VALIDATION_ERROR');
  });

  it('fechar aplica a tag de quem fecha, gera o link do formulário e audita', async () => {
    const customer = await newCustomer(w);
    const open = await openOrder(w.anna, customer.id, [{ productId: w.second.id, condition: 'CASH' }]);
    const closed = (await w.anna.client.post(`/orders/${open.id}/close`).expect(200)).body;
    expect(closed).toMatchObject({ status: 'CLOSED', seller: { id: w.anna.user.id } });
    expect(closed.closedAt).not.toBeNull();
    expect(closed.formUrl).toMatch(/^http:\/\/app\.test\/formulario#[\w-]{20,}$/);
    await w.anna.client.post(`/orders/${open.id}/close`).expect(409);
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'order.closed', entityId: open.id } })).toBe(1);
    // editar itens depois de fechado é recusado
    const edit = await w.anna.client.put(`/orders/${open.id}/items`).send({ items: [{ productId: w.second.id, condition: 'CASH' }] }).expect(409);
    expect(edit.body.code).toBe('ORDER_INVALID_STATE');
  });

  it('BLOQUEIO CONCORRENTE: dois vendedores fecham o mesmo participante+produto; só um vence', async () => {
    const customer = await newCustomer(w);
    const [a, b] = await Promise.all([
      openOrder(w.anna, customer.id, [{ productId: w.second.id, condition: 'CASH' }]),
      openOrder(w.bruno, customer.id, [{ productId: w.second.id, condition: 'CASH' }]),
    ]);
    const results = await Promise.all([
      w.anna.client.post(`/orders/${a.id}/close`),
      w.bruno.client.post(`/orders/${b.id}/close`),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expect(loser.body.code).toBe('PRODUCT_ALREADY_CLAIMED');
    expect(loser.body.message).toMatch(/^Já atribuído a (Anna V\.|Bruno V\.) às \d{2}h\d{2}\.$/);
    expect(loser.body.meta).toMatchObject({ sellerName: expect.any(String), orderNumber: expect.any(Number) });
    const claimed = await w.ctx.prisma.order.count({
      where: { customerId: customer.id, status: 'CLOSED' },
    });
    expect(claimed).toBe(1);
  });

  it('segundo vendedor depois do primeiro também é bloqueado; outro produto e o mesmo vendedor passam', async () => {
    const customer = await newCustomer(w);
    await closedOrder(w.anna, customer.id, w.product.id);
    const refused = await w.bruno.client
      .post(`/orders/${(await openOrder(w.bruno, customer.id, [{ productId: w.product.id, condition: 'CASH' }])).id}/close`)
      .expect(409);
    expect(refused.body.code).toBe('PRODUCT_ALREADY_CLAIMED');
    expect(refused.body.meta.sellerName).toBe('Anna V.');
    await closedOrder(w.bruno, customer.id, w.second.id); // outro produto
    await closedOrder(w.anna, customer.id, w.product.id); // mesmo vendedor
  });

  it('venda sem credenciamento: só o caixa; sem tag; cadastra o comprador na hora e reaproveita o documento', async () => {
    const cpf = generateCpf();
    const body = {
      direct: true,
      newCustomer: { name: 'Comprador Avulso', document: cpf, phone: '11987654321' },
      items: [{ productId: w.second.id, condition: 'CASH' }],
    };
    await w.anna.client.post('/orders').send(body).expect(403);
    const res = await w.cashier.client.post('/orders').send(body).expect(201);
    expect(res.body).toMatchObject({ status: 'CLOSED', channel: 'CASHIER', seller: null });
    expect(res.body.formUrl).toContain('/formulario#');
    expect(res.body.customer.name).toBe('Comprador Avulso');
    const again = await w.cashier.client.post('/orders').send({ ...body, items: [{ productId: w.product.id, condition: 'CASH' }] }).expect(201);
    expect(again.body.customer.id).toBe(res.body.customer.id);
    expect(await w.ctx.prisma.customer.count({ where: { document: cpf } })).toBe(1);
    // o caixa não monta pedido de vendedor
    const customer = await newCustomer(w);
    await w.cashier.client.post('/orders').send({ customerId: customer.id, items: [{ productId: w.second.id, condition: 'CASH' }] }).expect(403);
    // venda sem credenciamento também respeita o bloqueio
    const claimedCustomer = await newCustomer(w);
    await closedOrder(w.anna, claimedCustomer.id, w.second.id);
    const blocked = await w.cashier.client.post('/orders').send({ direct: true, customerId: claimedCustomer.id, items: [{ productId: w.second.id, condition: 'CASH' }] }).expect(409);
    expect(blocked.body.code).toBe('PRODUCT_ALREADY_CLAIMED');
  });

  it('líder não toma a tag do vendedor: não fecha o pedido aberto do time (canClose=false, 403); admin fecha com a tag do criador', async () => {
    const customer = await newCustomer(w);
    const open = await openOrder(w.anna, customer.id, [{ productId: w.second.id, condition: 'CASH' }]);
    const seen = await w.leader.client.get(`/orders/${open.id}`).expect(200);
    expect(seen.body.permissions.canClose).toBe(false);
    await w.leader.client.post(`/orders/${open.id}/close`).expect(403);
    const closed = (await w.admin.client.post(`/orders/${open.id}/close`).expect(200)).body;
    expect(closed.seller.id).toBe(w.anna.user.id);
  });

  it('VAGAS NA VENDA DIRETA: duas vendas diretas concorrentes na última vaga; só uma passa', async () => {
    const last = await w.ctx.prisma.product.create({
      data: { eventId: w.event.id, name: 'Produto Gama', cashPriceCents: 10_000, seats: 1, sortOrder: 9 },
    });
    const [c1, c2] = [await newCustomer(w), await newCustomer(w)];
    const results = await Promise.all(
      [c1, c2].map((c) =>
        w.cashier.client.post('/orders').send({ direct: true, customerId: c.id, items: [{ productId: last.id, condition: 'CASH' }] }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('escopo: vendedor de outro time não vê o pedido (404); líder do time e caixa veem', async () => {
    const customer = await newCustomer(w);
    const order = await closedOrder(w.anna, customer.id, w.second.id);
    await w.carla.client.get(`/orders/${order.id}`).expect(404);
    await w.carla.client.post(`/orders/${order.id}/discard`).expect(404);
    await w.leader.client.get(`/orders/${order.id}`).expect(200);
    await w.cashier.client.get(`/orders/${order.id}`).expect(200);
    const mine = await w.carla.client.get('/orders?scope=ALL').expect(200);
    expect(mine.body.items.some((o: { id: string }) => o.id === order.id)).toBe(false);
    const team = await w.leader.client.get('/orders?scope=ALL').expect(200);
    expect(team.body.items.some((o: { id: string }) => o.id === order.id)).toBe(true);
  });

  it('listas: fila do caixa só para o caixa/admin, mais antigos primeiro, com total', async () => {
    await w.anna.client.get('/orders?scope=CASHIER_QUEUE').expect(403);
    const queue = await w.cashier.client.get('/orders?scope=CASHIER_QUEUE').expect(200);
    expect(queue.body.queueCount).toBeGreaterThan(0);
    expect(queue.body.queueCents).toBeGreaterThan(0);
    const dates = queue.body.items.map((o: { closedAt: string }) => o.closedAt);
    expect([...dates].sort()).toEqual(dates);
    expect(queue.body.items.every((o: { status: string }) => ['CLOSED', 'FORM_FILLED'].includes(o.status))).toBe(true);
    const byNumber = await w.cashier.client.get(`/orders?scope=ALL&q=${queue.body.items[0].number}`).expect(200);
    expect(byNumber.body.items.map((o: { number: number }) => o.number)).toContain(queue.body.items[0].number);
  });

  it('troca de tag: só o admin, com motivo; auditada com antes e depois; vendedor e líder recebem 403', async () => {
    const customer = await newCustomer(w);
    const order = await closedOrder(w.anna, customer.id, w.second.id);
    const body = { sellerId: w.bruno.user.id, reason: 'Corrigindo a atribuição' };
    await w.anna.client.patch(`/orders/${order.id}/seller`).send(body).expect(403);
    await w.leader.client.patch(`/orders/${order.id}/seller`).send(body).expect(403);
    await w.admin.client.patch(`/orders/${order.id}/seller`).send({ sellerId: w.bruno.user.id }).expect(422);
    const res = await w.admin.client.patch(`/orders/${order.id}/seller`).send(body).expect(200);
    expect(res.body.seller.id).toBe(w.bruno.user.id);
    const audit = await w.ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'order.seller_changed', entityId: order.id } });
    expect(audit.metadata).toMatchObject({
      reason: 'Corrigindo a atribuição',
      before: { id: w.anna.user.id },
      after: { id: w.bruno.user.id },
    });
    // mesma tag de novo é recusada; null = venda sem credenciamento
    await w.admin.client.patch(`/orders/${order.id}/seller`).send(body).expect(409);
    const none = await w.admin.client.patch(`/orders/${order.id}/seller`).send({ sellerId: null, reason: 'Venda do caixa' }).expect(200);
    expect(none.body.seller).toBeNull();
  });

  it('contrato assinado: só admin e só depois de pago', async () => {
    const customer = await newCustomer(w);
    const order = await closedOrder(w.anna, customer.id, w.second.id);
    await w.anna.client.post(`/orders/${order.id}/contract-signed`).expect(403);
    const early = await w.admin.client.post(`/orders/${order.id}/contract-signed`).expect(409);
    expect(early.body.code).toBe('ORDER_INVALID_STATE');
    const paid = await paidOrder(w, w.anna, (await newCustomer(w)).id, w.second.id);
    const signed = await w.admin.client.post(`/orders/${paid.id}/contract-signed`).expect(200);
    expect(signed.body).toMatchObject({ status: 'CONTRACT_SIGNED' });
    expect(signed.body.contractSignedAt).not.toBeNull();
  });

  it('descartar: só pedido aberto; some do escopo de bloqueio', async () => {
    const customer = await newCustomer(w);
    const open = await openOrder(w.bruno, customer.id, [{ productId: w.second.id, condition: 'CASH' }]);
    const res = await w.bruno.client.post(`/orders/${open.id}/discard`).expect(200);
    expect(res.body.status).toBe('CANCELED');
    await w.bruno.client.post(`/orders/${open.id}/close`).expect(409);
    const closed = await closedOrder(w.anna, customer.id, w.second.id);
    await w.anna.client.post(`/orders/${closed.id}/discard`).expect(409);
  });

  describe('renovar link do formulário (POST /orders/:id/form-link/renew)', () => {
    const renew = (who: { client: SalesWorld['anna']['client'] }, id: string) => who.client.post(`/orders/${id}/form-link/renew`);

    it('renova por 7 dias sem mudar o token, audita e publica; permissões e estados', async () => {
      const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
      expect(order.formPending).toBe(true);
      expect(order.permissions.canRenewFormLink).toBe(true);
      const past = new Date(Date.now() - 60_000);
      await w.ctx.prisma.order.update({ where: { id: order.id }, data: { formExpiresAt: past } });
      const publish = vi.spyOn(w.ctx.realtime, 'publish');
      const before = Date.now();
      const res = (await renew(w.anna, order.id).expect(200)).body;
      expect(res.formUrl).toBe(order.formUrl);
      const expires = new Date(res.formExpiresAt).getTime();
      expect(expires).toBeGreaterThanOrEqual(before + 7 * 86_400_000 - 1000);
      expect(expires).toBeLessThanOrEqual(Date.now() + 7 * 86_400_000 + 1000);
      expect(publish.mock.calls.some(([event]) => event === 'pedido:atualizado')).toBe(true);
      expect(await w.ctx.prisma.auditLog.count({ where: { action: 'order.form_link_renewed', entityId: order.id } })).toBe(1);
      await renew(w.leader, order.id).expect(200);
      await renew(w.admin, order.id).expect(200);
      await renew(w.cashier, order.id).expect(200);
      await renew(w.carla, order.id).expect(404);
    });

    it('sem pendência (formulário completo) ou pedido aberto/cancelado: 409', async () => {
      const open = await openOrder(w.anna, (await newCustomer(w)).id, [{ productId: w.second.id, condition: 'CASH' }]);
      await renew(w.anna, open.id).expect(409);
      const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
      await w.ctx.prisma.order.update({ where: { id: order.id }, data: { formFilledAt: new Date() } });
      const done = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
      expect(done).toMatchObject({ formPending: false });
      expect(done.permissions.canRenewFormLink).toBe(false);
      expect((await renew(w.anna, order.id).expect(409)).body.code).toBe('ORDER_INVALID_STATE');
      // sócio marcado sem dados volta a ser pendente
      await w.ctx.prisma.order.update({ where: { id: order.id }, data: { includesPartner: true } });
      const pending = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
      expect(pending).toMatchObject({ formPending: true });
      expect(pending.permissions.canRenewFormLink).toBe(true);
      await renew(w.anna, order.id).expect(200);
    });
  });

  describe('sócio (PUT /orders/:id/partner)', () => {
    const put = (who: { client: SalesWorld['anna']['client'] }, id: string, includesPartner: boolean) =>
      who.client.put(`/orders/${id}/partner`).send({ includesPartner });

    it('marca e desmarca com recálculo, SSE e auditoria; troca de itens mantém o sócio e zera o desconto', async () => {
      const open = await openOrder(w.anna, (await newCustomer(w)).id, [{ productId: w.second.id, condition: 'CASH' }]);
      expect(open.permissions.canEditPartner).toBe(true);
      const publish = vi.spyOn(w.ctx.realtime, 'publish');
      const on = (await put(w.anna, open.id, true).expect(200)).body;
      expect(on).toMatchObject({ includesPartner: true, partnerSurchargeCents: 15_000, totalCents: 65_000, subtotalCents: 50_000 });
      expect(publish.mock.calls.some(([event]) => event === 'pedido:atualizado')).toBe(true);
      // idempotente: repetir não duplica auditoria
      await put(w.anna, open.id, true).expect(200);
      expect(await w.ctx.prisma.auditLog.count({ where: { action: 'order.partner_changed', entityId: open.id } })).toBe(1);
      const items = (
        await w.anna.client.put(`/orders/${open.id}/items`).send({ items: [{ productId: w.second.id, condition: 'CASH' }, { productId: w.second.id, condition: 'CASH' }] }).expect(200)
      ).body;
      expect(items).toMatchObject({ includesPartner: true, subtotalCents: CASH_PRICE, partnerSurchargeCents: 30_000, totalCents: 130_000, discountBps: 0 });
      const listed = (await w.anna.client.get('/orders?scope=MINE').expect(200)).body.items.find((o: { id: string }) => o.id === open.id);
      expect(listed.includesPartner).toBe(true);
      const off = (await put(w.anna, open.id, false).expect(200)).body;
      expect(off).toMatchObject({ includesPartner: false, partnerSurchargeCents: 0, totalCents: CASH_PRICE });
      const audit = await w.ctx.prisma.auditLog.findMany({ where: { action: 'order.partner_changed', entityId: open.id } });
      expect(audit).toHaveLength(2);
    });

    it('permissões: líder do time e admin podem; outro time, caixa: 404/403; caixa sem canEditPartner', async () => {
      const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
      await put(w.leader, order.id, true).expect(200);
      await put(w.admin, order.id, false).expect(200);
      await put(w.carla, order.id, true).expect(404);
      await put(w.cashier, order.id, true).expect(403);
      const asCashier = (await w.cashier.client.get(`/orders/${order.id}`).expect(200)).body;
      expect(asCashier.permissions.canEditPartner).toBe(false);
    });

    it('desmarcar apaga os dados do sócio enviados pelo cliente; pedido com pagamento ou pago: 409', async () => {
      const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
      await put(w.anna, order.id, true).expect(200);
      const partnerCpf = generateCpf();
      await w.ctx.prisma.orderPartner.create({
        data: { orderId: order.id, fullName: 'Socio X', document: partnerCpf, jobTitle: 'Sócio', email: 's@exemplo.test', phone: '11999999999' },
      });
      // cópia do sócio nas respostas do formulário (vai para o contrato)
      await w.ctx.prisma.orderContractForm.create({
        data: { orderId: order.id, answers: { includesPartner: true, partner: { fullName: 'Socio X', document: partnerCpf }, acceptsTerms: true } },
      });
      const detail = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
      expect(detail.partner).toMatchObject({ fullName: 'Socio X' });
      expect(detail.partner.documentMasked).toMatch(/^\*\*\*\./);
      await put(w.anna, order.id, false).expect(200);
      expect(await w.ctx.prisma.orderPartner.count({ where: { orderId: order.id } })).toBe(0);
      expect((await w.anna.client.get(`/orders/${order.id}`)).body.partner).toBeNull();
      const form = await w.ctx.prisma.orderContractForm.findUniqueOrThrow({ where: { orderId: order.id } });
      expect(form.answers).toMatchObject({ includesPartner: false, partner: null, acceptsTerms: true });
      expect(JSON.stringify(form.answers)).not.toContain(partnerCpf);

      await pay(w, w.cashier, order.id, 10_000).then((r) => expect(r.status).toBe(201));
      const withPayment = (await w.anna.client.get(`/orders/${order.id}`).expect(200)).body;
      expect(withPayment.permissions.canEditPartner).toBe(false);
      expect((await put(w.anna, order.id, true).expect(409)).body.code).toBe('ORDER_INVALID_STATE');
      const paid = await paidOrder(w, w.anna, (await newCustomer(w)).id, w.second.id);
      await put(w.anna, paid.id, true).expect(409);
    });

    it('com sócio, o pagamento e a meta usam o total com acréscimo', async () => {
      const order = await closedOrder(w.anna, (await newCustomer(w)).id, w.second.id);
      await put(w.anna, order.id, true).expect(200);
      const over = await pay(w, w.anna, order.id, 65_001);
      expect(over.status).toBe(422);
      const res = await pay(w, w.anna, order.id, 65_000, { confirmDuplicate: true });
      expect(res.status).toBe(201);
      expect(res.body.order).toMatchObject({ status: 'PAYMENT_REVIEW', totalCents: 65_000, sentToReview: true });
    });
  });
});

describe('segunda cadeira, valores negociados e venda manual (admin)', () => {
  let w: SalesWorld;
  let academy: { id: string };
  beforeAll(async () => {
    w = await createSalesWorld();
    academy = await w.ctx.prisma.product.create({
      data: { eventId: w.event.id, name: 'Academia Empresarial', cashPriceCents: 40_000, secondSeatEnabled: true, sortOrder: 5 },
    });
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  it('segunda cadeira: +50% sobre o subtotal só em produto que permite; soma com o sócio; auditada', async () => {
    const customer = await newCustomer(w);
    const order = await openOrder(w.anna, customer.id, [{ productId: academy.id, condition: 'CASH' }]);
    expect(order.secondSeatAvailable).toBe(true);
    expect(order.permissions.canEditSecondSeat).toBe(true);
    const withSeat = (await w.anna.client.put(`/orders/${order.id}/second-seat`).send({ includesSecondSeat: true }).expect(200)).body;
    expect(withSeat).toMatchObject({ includesSecondSeat: true, secondSeatSurchargeCents: 20_000, totalCents: 60_000 });
    const both = (await w.anna.client.put(`/orders/${order.id}/partner`).send({ includesPartner: true }).expect(200)).body;
    expect(both).toMatchObject({ partnerSurchargeCents: 12_000, secondSeatSurchargeCents: 20_000, totalCents: 72_000 });
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'order.second_seat_changed', entityId: order.id } })).toBe(1);
    const plain = await openOrder(w.anna, customer.id, [{ productId: w.second.id, condition: 'CASH' }]);
    expect(plain.secondSeatAvailable).toBe(false);
    expect(plain.permissions.canEditSecondSeat).toBe(false);
    const refused = await w.anna.client.put(`/orders/${plain.id}/second-seat`).send({ includesSecondSeat: true }).expect(422);
    expect(refused.body.code).toBe('VALIDATION_ERROR');
  });

  it('valores negociados: só o admin, com motivo; recalcula acréscimos e total; marca o item como negociado', async () => {
    const customer = await newCustomer(w);
    const order = await closedOrder(w.anna, customer.id, academy.id);
    await w.anna.client.put(`/orders/${order.id}/second-seat`).send({ includesSecondSeat: true }).expect(200);
    const itemId = order.items[0].id;
    await w.anna.client.put(`/orders/${order.id}/prices`).send({ items: [{ id: itemId, unitPriceCents: 30_000 }], reason: 'Negociado' }).expect(403);
    const seen = (await w.admin.client.get(`/orders/${order.id}`).expect(200)).body;
    expect(seen.permissions.canEditPrices).toBe(true);
    const changed = (
      await w.admin.client.put(`/orders/${order.id}/prices`).send({ items: [{ id: itemId, unitPriceCents: 30_000 }], reason: 'Negociado no estande' }).expect(200)
    ).body;
    expect(changed).toMatchObject({ subtotalCents: 30_000, secondSeatSurchargeCents: 15_000, totalCents: 45_000 });
    expect(changed.items[0]).toMatchObject({ unitPriceCents: 30_000, negotiated: true });
    const back = (await w.admin.client.put(`/orders/${order.id}/prices`).send({ items: [{ id: itemId, unitPriceCents: 40_000 }], reason: 'Voltou à tabela' }).expect(200)).body;
    expect(back.items[0].negotiated).toBe(false);
    const audits = await w.ctx.prisma.auditLog.findMany({ where: { action: 'order.prices_changed', entityId: order.id }, orderBy: { occurredAt: 'asc' } });
    expect(audits).toHaveLength(2);
    expect((audits[0]!.metadata as { reason: string }).reason).toBe('Negociado no estande');
    const other = await w.admin.client.put(`/orders/${order.id}/prices`).send({ items: [{ id: order.id, unitPriceCents: 1 }], reason: 'Item errado' }).expect(422);
    expect(other.body.code).toBe('VALIDATION_ERROR');
  });

  it('venda manual: só o admin; nasce fechada com a tag escolhida, valor negociado, sócio e segunda cadeira', async () => {
    const customer = await newCustomer(w);
    const body = {
      manual: true,
      customerId: customer.id,
      sellerId: w.anna.user.id,
      includesPartner: true,
      includesSecondSeat: true,
      items: [{ productId: academy.id, condition: 'CASH', unitPriceCents: 36_000 }],
    };
    await w.anna.client.post('/orders').send(body).expect(403);
    await w.cashier.client.post('/orders').send(body).expect(403);
    const res = await w.admin.client.post('/orders').send(body).expect(201);
    expect(res.body).toMatchObject({
      status: 'CLOSED',
      channel: 'SELLER',
      seller: { id: w.anna.user.id },
      subtotalCents: 36_000,
      partnerSurchargeCents: 10_800,
      secondSeatSurchargeCents: 18_000,
      totalCents: 64_800,
      includesPartner: true,
      includesSecondSeat: true,
    });
    expect(res.body.items[0]).toMatchObject({ unitPriceCents: 36_000, negotiated: true });
    expect(res.body.formUrl).toContain('/formulario#');
    expect(await w.ctx.prisma.auditLog.count({ where: { action: 'order.closed', entityId: res.body.id } })).toBe(1);
    const blocked = await w.admin.client.post('/orders').send({ ...body, sellerId: w.bruno.user.id }).expect(409);
    expect(blocked.body.code).toBe('PRODUCT_ALREADY_CLAIMED');
    const badSeller = await w.admin.client.post('/orders').send({ ...body, customerId: (await newCustomer(w)).id, sellerId: w.cashier.user.id }).expect(422);
    expect(badSeller.body.code).toBe('VALIDATION_ERROR');
    const noTag = (
      await w.admin.client
        .post('/orders')
        .send({ manual: true, customerId: (await newCustomer(w)).id, sellerId: null, items: [{ productId: w.second.id, condition: 'CASH' }] })
        .expect(201)
    ).body;
    expect(noTag).toMatchObject({ status: 'CLOSED', channel: 'CASHIER', seller: null, totalCents: 50_000 });
    expect(noTag.items[0].negotiated).toBe(false);
  });

  it('venda manual com inscrito novo: cadastra a pessoa com todos os dados e o ingresso no evento', async () => {
    const cpf = generateCpf();
    const res = await w.admin.client
      .post('/orders')
      .send({
        manual: true,
        sellerId: w.carla.user.id,
        newCustomer: {
          name: 'Inscrita Manual',
          document: cpf,
          phone: '11988887777',
          email: 'inscrita@exemplo.test',
          company: 'Empresa Inscrita',
          jobTitle: 'Diretora',
          companyDocument: '11222333000181',
          tier: 'VIP',
        },
        items: [{ productId: academy.id, condition: 'CASH' }],
      })
      .expect(201);
    expect(res.body).toMatchObject({ status: 'CLOSED', seller: { id: w.carla.user.id }, customer: { name: 'Inscrita Manual', tier: 'VIP' } });
    const customer = await w.ctx.prisma.customer.findUnique({ where: { document: cpf } });
    expect(customer).toMatchObject({ jobTitle: 'Diretora', company: 'Empresa Inscrita', companyDocument: '11222333000181' });
    expect(await w.ctx.prisma.ticket.count({ where: { customerId: customer!.id, eventId: w.event.id } })).toBe(1);
    expect(res.body.ticketId).not.toBeNull();
    const list = (await w.admin.client.get('/orders').query({ scope: 'ALL', sellerId: w.carla.user.id }).expect(200)).body;
    expect(list.items.length).toBeGreaterThan(0);
    expect(list.items.every((o: { seller: { id: string } }) => o.seller.id === w.carla.user.id)).toBe(true);
    const academyRow = list.productTotals.find((row: { product: { id: string } }) => row.product.id === academy.id);
    expect(academyRow).toMatchObject({ count: 1, totalCents: 40_000 });
    expect(list.totalCents).toBe(40_000);
  });
});
