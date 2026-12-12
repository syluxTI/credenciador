/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closedOrder, createSalesWorld, newCustomer, openOrder, type SalesWorld } from '../orders/sales-fixtures.js';

describe('cardápio (products)', () => {
  let w: SalesWorld;
  beforeAll(async () => {
    w = await createSalesWorld();
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  it('lista ativos com vagas restantes; qualquer perfil da equipe vê', async () => {
    const res = await w.anna.client.get('/products').expect(200);
    expect(res.body.items.map((p: { name: string }) => p.name)).toEqual(['Produto Alfa', 'Produto Beta']);
    const alfa = res.body.items[0];
    expect(alfa).toMatchObject({ seats: 3, seatsRemaining: 3, isAvailable: true, cashPriceCents: 100_000 });
    expect(res.body.validFrom).toBe('2026-11-20');
    expect(res.body.validTo).toBe('2026-11-26');
  });

  it('só o admin cria e edita; vendedor recebe 403', async () => {
    const body = { name: 'Produto Gama', cashPriceCents: 7_000 };
    await w.anna.client.post('/products').send(body).expect(403);
    await w.cashier.client.patch(`/products/${w.product.id}`).send({ isActive: false }).expect(403);
    const created = await w.admin.client.post('/products').send(body).expect(201);
    expect(created.body).toMatchObject({ name: 'Produto Gama', isActive: true, seats: null, seatsRemaining: null });
    await w.admin.client.post('/products').send(body).expect(409);
    const audit = await w.ctx.prisma.auditLog.count({ where: { action: 'product.created', entityId: created.body.id } });
    expect(audit).toBe(1);
  });

  it('parcelado exige o máximo de parcelas', async () => {
    await w.admin.client.post('/products').send({ name: 'Sem parcelas', cashPriceCents: 1000, installmentPriceCents: 1200 }).expect(422);
  });

  it('inativos só aparecem para o admin (includeInactive) e não entram em pedido', async () => {
    const hidden = await w.admin.client.post('/products').send({ name: 'Produto Oculto', cashPriceCents: 9_000, isActive: false }).expect(201);
    const seller = await w.anna.client.get('/products?includeInactive=true').expect(200);
    expect(seller.body.items.some((p: { id: string }) => p.id === hidden.body.id)).toBe(false);
    await w.anna.client.get(`/products/${hidden.body.id}`).expect(404);
    const admin = await w.admin.client.get('/products?includeInactive=true').expect(200);
    expect(admin.body.items.some((p: { id: string }) => p.id === hidden.body.id)).toBe(true);
    const customer = await newCustomer(w);
    const refused = await w.anna.client.post('/orders').send({ customerId: customer.id, items: [{ productId: hidden.body.id, condition: 'CASH' }] }).expect(409);
    expect(refused.body.code).toBe('PRODUCT_UNAVAILABLE');
  });

  it('vagas: fechar pedidos consome; esgotado vira indisponível', async () => {
    const [c1, c2, c3, c4] = await Promise.all([newCustomer(w), newCustomer(w), newCustomer(w), newCustomer(w)]);
    await closedOrder(w.anna, c1.id, w.product.id);
    await closedOrder(w.anna, c2.id, w.product.id);
    let list = await w.anna.client.get('/products').expect(200);
    expect(list.body.items.find((p: { id: string }) => p.id === w.product.id).seatsRemaining).toBe(1);
    await closedOrder(w.anna, c3.id, w.product.id);
    list = await w.anna.client.get('/products').expect(200);
    expect(list.body.items.find((p: { id: string }) => p.id === w.product.id)).toMatchObject({ seatsRemaining: 0, isAvailable: false });
    const refused = await w.anna.client.post('/orders').send({ customerId: c4.id, items: [{ productId: w.product.id, condition: 'CASH' }] }).expect(409);
    expect(refused.body.code).toBe('PRODUCT_UNAVAILABLE');
  });

  it('produto vencido fica indisponível; mudar o preço não altera pedido existente', async () => {
    const customer = await newCustomer(w);
    const order = await openOrder(w.bruno, customer.id, [{ productId: w.second.id, condition: 'CASH' }]);
    expect(order.items[0].unitPriceCents).toBe(50_000);
    await w.admin.client.patch(`/products/${w.second.id}`).send({ cashPriceCents: 60_000 }).expect(200);
    const again = await w.bruno.client.get(`/orders/${order.id}`).expect(200);
    expect(again.body.items[0].unitPriceCents).toBe(50_000);
    await w.admin.client.patch(`/products/${w.second.id}`).send({ validUntil: '2020-01-01T00:00:00.000Z' }).expect(200);
    const list = await w.anna.client.get('/products').expect(200);
    expect(list.body.items.find((p: { id: string }) => p.id === w.second.id).isAvailable).toBe(false);
  });
});
