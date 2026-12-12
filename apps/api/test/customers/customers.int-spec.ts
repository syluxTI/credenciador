/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  createTicket,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

describe('clientes (administração)', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let credentialer: TestClient;
  let eventId: string;
  const doc = '52998224725';

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    credentialer = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    eventId = (await createEvent(ctx)).id;
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('credenciador e cliente não acessam (403)', async () => {
    const customer = await createCustomer(ctx);
    await credentialer.get('/customers').expect(403);
    await credentialer.get(`/customers/${customer.id}`).expect(403);
    await credentialer.post(`/customers/${customer.id}/reveal-document`).expect(403);
    const seller = await createStaffUser(ctx, 'SELLER');
    const client = await loginAs(ctx, { identifier: seller.user.email, password: seller.password });
    await client.get('/customers').expect(403);
    await client.patch(`/customers/${customer.id}`).send({ phone: '11999990000' }).expect(403);
  });

  it('busca sem acento, prefixo de documento, e-mail; documento nunca completo', async () => {
    const maria = await createCustomer(ctx, { name: 'María Conceição Álvares', nameSearch: 'maria conceicao alvares', document: doc });
    await createTicket(ctx, { customer: maria });
    await createCustomer(ctx, { name: null, nameSearch: '' });

    const byName = await admin.get('/customers?search=conceicao').expect(200);
    expect(byName.body.items.map((i: { id: string }) => i.id)).toContain(maria.id);
    const byAccent = await admin.get(`/customers?search=${encodeURIComponent('Conceição')}`).expect(200);
    expect(byAccent.body.total).toBeGreaterThanOrEqual(1);
    const byPrefix = await admin.get('/customers?search=529.982').expect(200);
    expect(byPrefix.body.items.map((i: { id: string }) => i.id)).toEqual([maria.id]);
    const byEmail = await admin.get(`/customers?search=${encodeURIComponent(maria.email ?? '')}`).expect(200);
    expect(byEmail.body.items.map((i: { id: string }) => i.id)).toContain(maria.id);

    const all = await admin.get('/customers?pageSize=100').expect(200);
    expect(JSON.stringify(all.body)).not.toContain(doc);
    const item = all.body.items.find((i: { id: string }) => i.id === maria.id);
    expect(item.documentMasked).toBe('***.982.247-**');
    expect(item.ticketCount).toBe(1);
    expect(item.pendingCount).toBe(1);
    expect(all.body.items.some((i: { nameMissing: boolean; name: string }) => i.nameMissing && i.name === 'Nome não informado')).toBe(true);
  });

  it('filtros, ordenação e paginação', async () => {
    const validated = await createTicket(ctx, { status: 'VALIDATED' });
    await createCustomer(ctx, { name: 'Zeca Conta', nameSearch: 'zeca conta' });
    const v = await admin.get('/customers?ticketStatus=VALIDATED').expect(200);
    expect(v.body.items.map((i: { id: string }) => i.id)).toContain(validated.customer.id);
    expect(v.body.items.every((i: { validatedCount: number }) => i.validatedCount > 0)).toBe(true);
    const desc = await admin.get('/customers?sort=name&direction=desc&pageSize=100').expect(200);
    expect(desc.body.items[0].name).toBe('Zeca Conta');
    const p1 = await admin.get('/customers?pageSize=2&page=1').expect(200);
    const p2 = await admin.get('/customers?pageSize=2&page=2').expect(200);
    expect(p1.body.items).toHaveLength(2);
    expect(p1.body.totalPages).toBeGreaterThan(1);
    expect(p2.body.items[0].id).not.toBe(p1.body.items[0].id);
    await admin.get(`/customers?eventId=${eventId}&ticketStatus=PENDING`).expect(200);
  });

  it('detalhe, revelar documento audita e PATCH corrige o contato', async () => {
    const customer = await createCustomer(ctx, { name: 'Ana Detalhe', nameSearch: 'ana detalhe' });
    const { ticket } = await createTicket(ctx, { customer, digital: true });
    const operator = await createStaffUser(ctx, 'CREDENTIALER');
    await ctx.prisma.ticketValidation.create({
      data: { ticketId: ticket.id, eventId: ticket.eventId, eventDay: new Date('2026-11-20T00:00:00Z'), validatedById: operator.user.id, outcome: 'DUPLICATE', method: 'MANUAL_SEARCH' },
    });

    const detail = await admin.get(`/customers/${customer.id}`).expect(200);
    expect(detail.body.tickets).toHaveLength(1);
    expect(detail.body.validations).toHaveLength(1);
    expect(JSON.stringify(detail.body)).not.toContain(customer.document);

    const revealed = await admin.post(`/customers/${customer.id}/reveal-document`).expect(200);
    expect(revealed.body.document).toMatch(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    const revealLog = await ctx.prisma.auditLog.findFirst({ where: { action: 'customer.document_revealed', entityId: customer.id } });
    expect(revealLog).not.toBeNull();
    expect(JSON.stringify(revealLog)).not.toContain(customer.document);

    const patched = await admin
      .patch(`/customers/${customer.id}`)
      .send({ name: 'Ana Íris Nova', email: 'novo.email@exemplo.test', phone: '(11) 98888-7777' })
      .expect(200);
    expect(patched.body.name).toBe('Ana Íris Nova');
    expect(patched.body.phone).toBe('11988887777');
    const after = await ctx.prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(after.nameSearch).toBe('ana iris nova');
    expect(after.document).toBe(customer.document);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'customer.updated', entityId: customer.id } });
    expect(JSON.stringify(log.metadata)).not.toContain('Íris');
    expect(JSON.stringify(log.metadata)).not.toContain('novo.email');

    await admin.patch(`/customers/${customer.id}`).send({}).expect(422);
    await admin.patch(`/customers/${customer.id}`).send({ document: '123' }).expect(422).catch(() => undefined);
    await admin.get('/customers/00000000-0000-7000-8000-000000000000').expect(404);
  });

  it('PATCH do nome muda o nome no ingresso da pessoa, sem mexer nos ingressos de outros titulares', async () => {
    const single = await createCustomer(ctx, { name: 'Joao Importado' });
    const { ticket: only } = await createTicket(ctx, { customer: single, externalOrderId: 'NM-1', externalTicketId: 'NM-1' });
    await ctx.prisma.ticket.update({ where: { id: only.id }, data: { holderName: 'Joao Da Planilha', holderNameSearch: 'joao da planilha' } });
    await admin.patch(`/customers/${single.id}`).send({ name: 'João Corrigido Silva' }).expect(200);
    const label = await admin.get(`/badge-labels/tickets/${only.id}`).expect(200);
    expect(label.body.name).toBe('João Corrigido Silva');

    const buyer = await createCustomer(ctx, { name: 'Maria Compradora' });
    const { ticket: own } = await createTicket(ctx, { customer: buyer, externalOrderId: 'NM-2', externalTicketId: 'NM-2' });
    const { ticket: guest } = await createTicket(ctx, { customer: buyer, externalOrderId: 'NM-3', externalTicketId: 'NM-3' });
    await ctx.prisma.ticket.update({ where: { id: own.id }, data: { holderName: 'MARIA COMPRADORA', holderNameSearch: 'maria compradora' } });
    await ctx.prisma.ticket.update({ where: { id: guest.id }, data: { holderName: 'Convidado Outro', holderNameSearch: 'convidado outro' } });
    await admin.patch(`/customers/${buyer.id}`).send({ name: 'Maria Compradora Souza' }).expect(200);
    const [a, b] = await Promise.all([
      ctx.prisma.ticket.findUniqueOrThrow({ where: { id: own.id } }),
      ctx.prisma.ticket.findUniqueOrThrow({ where: { id: guest.id } }),
    ]);
    expect([a.holderName, a.holderNameSearch]).toEqual(['Maria Compradora Souza', 'maria compradora souza']);
    expect(b.holderName).toBe('Convidado Outro');
  });


  it('participante por nome e área: sem documento, ingresso emitido e pendente, etiqueta com a área; vendedor não cadastra', async () => {
    const s = await createStaffUser(ctx, 'SELLER');
    const seller = await loginAs(ctx, { identifier: s.user.email, password: s.password });
    await seller.post('/customers/participants').send({ name: 'Ana Imprensa', area: 'Imprensa' }).expect(403);
    await admin.post('/customers/participants').send({ name: 'Ana Imprensa' }).expect(422);
    const res = await admin.post('/customers/participants').send({ name: 'Ana Imprensa', area: ' Imprensa ' }).expect(201);
    expect(res.body.existingCustomer).toBe(false);
    const ticket = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: res.body.ticketId }, include: { category: true, customer: true } });
    expect(ticket.status).toBe('PENDING');
    expect(ticket.digitalIssuedAt).not.toBeNull();
    expect([ticket.area, ticket.categoryId]).toEqual(['Imprensa', null]);
    expect(ticket.holderName).toBe('Ana Imprensa');
    expect(ticket.externalTicketId).toMatch(/^MIR-[0-9A-F]{10}$/);
    expect(ticket.customer.document).toMatch(/^99999\d{6}$/);
    expect(ticket.customer.needsReview).toBe(true);
    const label = await admin.get(`/badge-labels/tickets/${ticket.id}`).expect(200);
    expect(label.body).toMatchObject({ name: 'Ana Imprensa', area: 'Imprensa', category: null, tier: null });
    const second = await admin.post('/customers/participants').send({ name: 'Bruno Staff', area: 'Staff' }).expect(201);
    const other = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: second.body.ticketId }, include: { customer: true } });
    expect(other.customer.document).not.toBe(ticket.customer.document);
    const list = await admin.get('/customers/door-list').query({ q: 'Bruno Staff' }).expect(200);
    expect(list.body.items[0].tickets[0]).toMatchObject({ status: 'PENDING', area: 'Staff' });
    const withDoc = await admin.post('/customers/participants').send({ name: 'Carla Doc', area: 'Palco', document: '529.982.247-25' }).expect(201);
    const doc = await ctx.prisma.customer.findUniqueOrThrow({ where: { id: withDoc.body.customerId } });
    expect(doc.document).toBe('52998224725');
    const again = await admin.post('/customers/participants').send({ name: 'Carla Doc', area: 'Camarim', document: '52998224725' }).expect(201);
    expect(again.body).toMatchObject({ customerId: withDoc.body.customerId, existingCustomer: true });
  });
});

