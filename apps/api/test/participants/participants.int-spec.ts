/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { todayInTimezone } from '@credenciador/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createCategory,
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  createTicket,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

const today = todayInTimezone('America/Sao_Paulo');

describe('participantes (ativos e ficha)', () => {
  let ctx: TestApp;
  let seller: TestClient;
  let sellerUserId: string;
  let credentialer: TestClient;
  let checker: { id: string };
  let eventId: string;
  let vipId: string;
  let ana: { id: string; document: string };
  let bruno: { id: string; document: string };
  let carla: { id: string };

  async function checkin(ticketId: string) {
    await ctx.prisma.ticketValidation.create({
      data: { ticketId, eventId, eventDay: new Date(`${today}T00:00:00.000Z`), validatedById: checker.id, outcome: 'APPROVED', method: 'QR_EXTERNAL' },
    });
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    const s = await createStaffUser(ctx, 'SELLER');
    seller = await loginAs(ctx, { identifier: s.user.email, password: s.password });
    sellerUserId = s.user.id;
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    credentialer = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    checker = c.user;
    const event = await createEvent(ctx, { days: [new Date(`${today}T00:00:00.000Z`)] });
    eventId = event.id;
    const vip = await createCategory(ctx, event, 'VIP');
    vipId = vip.id;
    const silver = await createCategory(ctx, event, 'Silver');

    ana = await createCustomer(ctx, { name: 'Ana Álvares Souza', nameSearch: 'ana alvares souza', company: 'Alfa Tecnologia', companySearch: 'alfa tecnologia', phone: '11999990001' });
    bruno = await createCustomer(ctx, { name: 'Bruno Lima', nameSearch: 'bruno lima', company: 'Beta Foods', companySearch: 'beta foods' });
    carla = await createCustomer(ctx, { name: 'Carla Dias', nameSearch: 'carla dias' });
    const t1 = await createTicket(ctx, { event, customer: ana, category: vip, status: 'VALIDATED', externalTicketId: 'EDZ-001' });
    const t2 = await createTicket(ctx, { event, customer: bruno, category: silver });
    await createTicket(ctx, { event, customer: carla, category: silver, digital: true });
    await checkin(t1.ticket.id);
    await checkin(t2.ticket.id);
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('só a equipe de atendimento acessa (credenciador e anônimo não)', async () => {
    await credentialer.get('/participants').expect(403);
    await credentialer.get(`/participants/${ana.id}`).expect(403);
    await credentialer.post('/participants/lookup-qr').send({ payload: 'EDZ-001' }).expect(403);
    await seller.get('/participants').expect(200);
  });

  it('lista os ativos de hoje, com busca por nome sem acento, empresa e CPF; documento nunca completo', async () => {
    const list = await seller.get('/participants').expect(200);
    expect(list.body.activeTodayCount).toBe(2);
    expect(list.body.items.map((i: any) => i.customerId).sort()).toEqual([ana.id, bruno.id].sort());
    expect(list.body.items[0].activeSince).toBeTruthy();
    expect(JSON.stringify(list.body)).not.toContain(ana.document);

    const byName = await seller.get(`/participants?q=${encodeURIComponent('alvares')}`).expect(200);
    expect(byName.body.items.map((i: any) => i.customerId)).toEqual([ana.id]);
    expect(byName.body.items[0].category).toMatchObject({ name: 'VIP', tier: 'VIP' });
    const byCompany = await seller.get('/participants?q=beta').expect(200);
    expect(byCompany.body.items.map((i: any) => i.customerId)).toEqual([bruno.id]);
    const byCpf = await seller.get(`/participants?q=${ana.document}`).expect(200);
    expect(byCpf.body.items.map((i: any) => i.customerId)).toEqual([ana.id]);
    const prefix = await seller.get(`/participants?q=${bruno.document.slice(0, 5)}`).expect(200);
    expect(prefix.body.items.map((i: any) => i.customerId)).toContain(bruno.id);
    const tooShort = await seller.get('/participants?q=a').expect(200);
    expect(tooShort.body.total).toBe(0);
  });

  it('scope ALL inclui quem ainda não entrou; filtro por categoria', async () => {
    const all = await seller.get('/participants?scope=ALL').expect(200);
    expect(all.body.items.map((i: any) => i.customerId)).toContain(carla.id);
    expect(all.body.items.find((i: any) => i.customerId === carla.id).activeSince).toBeNull();
    const vip = await seller.get(`/participants?categoryId=${vipId}`).expect(200);
    expect(vip.body.items.map((i: any) => i.customerId)).toEqual([ana.id]);
  });

  it('selo de negociação: livre, fechado com o vendedor e pago; filtro por estado', async () => {
    const product = await ctx.prisma.product.create({ data: { eventId, name: 'Produto Teste', cashPriceCents: 100_000 } });
    const closed = await ctx.prisma.order.create({
      data: {
        eventId, customerId: ana.id, channel: 'SELLER', status: 'CLOSED', sellerId: sellerUserId, createdById: sellerUserId,
        subtotalCents: 100_000, totalCents: 100_000, closedAt: new Date(),
        items: { create: { productId: product.id, condition: 'CASH', unitPriceCents: 100_000 } },
      },
    });
    await ctx.prisma.order.create({
      data: {
        eventId, customerId: bruno.id, channel: 'SELLER', status: 'PAID', sellerId: sellerUserId, createdById: sellerUserId,
        subtotalCents: 50_000, totalCents: 50_000, closedAt: new Date(), paidAt: new Date(),
      },
    });
    const list = await seller.get('/participants').expect(200);
    const byId = Object.fromEntries(list.body.items.map((i: any) => [i.customerId, i.negotiation]));
    expect(byId[ana.id]).toMatchObject({ state: 'CLOSED', orderId: closed.id });
    expect(byId[ana.id].sellerDisplayName).toBeTruthy();
    expect(byId[bruno.id].state).toBe('PAID');

    const free = await seller.get('/participants?scope=ALL&negotiation=FREE').expect(200);
    expect(free.body.items.map((i: any) => i.customerId)).toEqual([carla.id]);
    const paid = await seller.get('/participants?scope=ALL&negotiation=PAID').expect(200);
    expect(paid.body.items.map((i: any) => i.customerId)).toEqual([bruno.id]);
    const fechado = await seller.get('/participants?scope=ALL&negotiation=CLOSED').expect(200);
    expect(fechado.body.items.map((i: any) => i.customerId)).toEqual([ana.id]);
  });

  it('ficha: documento mascarado, pedidos, ativo hoje; cliente inexistente = 404', async () => {
    const detail = await seller.get(`/participants/${ana.id}`).expect(200);
    expect(detail.body).toMatchObject({ customerId: ana.id, company: 'Alfa Tecnologia', phone: '11999990001' });
    expect(detail.body.activeSince).toBeTruthy();
    expect(detail.body.checkinDays).toEqual([today]);
    expect(detail.body.orders[0].productNames).toEqual(['Produto Teste']);
    expect(JSON.stringify(detail.body)).not.toContain(ana.document);
    await seller.get('/participants/0197a000-0000-7000-8000-000000000000').expect(404);
    await seller.get('/participants/nao-e-uuid').expect(422);
  });

  it('corrige o WhatsApp guardando o original, quem e quando; auditoria sem o número inteiro', async () => {
    const response = await seller.patch(`/participants/${ana.id}/phone`).send({ phone: '(21) 98888-7766' }).expect(200);
    expect(response.body).toMatchObject({ phone: '21988887766', phoneOriginal: '11999990001' });
    expect(response.body.phoneChangedByDisplayName).toBeTruthy();
    expect(response.body.phoneChangedAt).toBeTruthy();
    await seller.patch(`/participants/${ana.id}/phone`).send({ phone: '123' }).expect(422);
    await seller.patch(`/participants/${ana.id}/phone`).send({ phone: '' }).expect(422);
    const log = await ctx.prisma.auditLog.findFirst({ where: { action: 'customer.phone_changed', entityId: ana.id } });
    expect(log).not.toBeNull();
    expect(JSON.stringify(log?.metadata)).toContain('7766');
    expect(JSON.stringify(log?.metadata)).not.toContain('21988887766');
  });

  it('revela o CPF só por ação auditada', async () => {
    const response = await seller.post(`/participants/${ana.id}/reveal-document`).expect(200);
    expect(response.body.document.replace(/\D/g, '')).toBe(ana.document);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'customer.document_revealed', entityId: ana.id } })).toBe(1);
    await credentialer.post(`/participants/${ana.id}/reveal-document`).expect(403);
  });

  it('ler crachá: código Eduzz e QR nativo localizam a ficha sem fazer check-in', async () => {
    const external = await seller.post('/participants/lookup-qr').send({ payload: 'EDZ-001' }).expect(200);
    expect(external.body.customerId).toBe(ana.id);
    const ticket = await ctx.prisma.ticket.findFirstOrThrow({ where: { customerId: carla.id } });
    const credential = ctx.tickets.present(ticket);
    const native = await seller.post('/participants/lookup-qr').send({ payload: credential?.qrPayload }).expect(200);
    expect(native.body.customerId).toBe(carla.id);
    await seller.post('/participants/lookup-qr').send({ payload: 'NAO-EXISTE' }).expect(404);
    expect(await ctx.prisma.ticketValidation.count({ where: { ticketId: ticket.id } })).toBe(0);
  });

  it('quem tem dois ingressos validados conta e aparece uma vez só', async () => {
    const event = await ctx.prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    const vip = await ctx.prisma.ticketCategory.findUniqueOrThrow({ where: { id: vipId } });
    const extra = await createTicket(ctx, { event, customer: ana, category: vip });
    await checkin(extra.ticket.id);
    const list = await seller.get('/participants').expect(200);
    expect(list.body.activeTodayCount).toBe(2);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.total).toBe(2);
  });
});
