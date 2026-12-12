/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OrderFormTokenService } from '../../src/core/order-form-token/order-form-token.service.js';
import {
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

describe('WhatsApp por modelo', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let sellerA: TestClient;
  let sellerB: TestClient;
  let sellerAId: string;
  let credentialer: TestClient;
  let eventId: string;
  let withPhone: { id: string };
  let noPhone: { id: string };

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const sa = await createStaffUser(ctx, 'SELLER', { displayName: 'Pedro L.' });
    sellerA = await loginAs(ctx, { identifier: sa.user.email, password: sa.password });
    sellerAId = sa.user.id;
    const sb = await createStaffUser(ctx, 'SELLER');
    sellerB = await loginAs(ctx, { identifier: sb.user.email, password: sb.password });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    credentialer = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    eventId = (await createEvent(ctx, { name: 'Evento Teste', cashierLocation: 'Balcão 2' })).id;
    withPhone = await createCustomer(ctx, { name: 'Marina Costa Lima', nameSearch: 'marina costa lima', phone: '11998123344' });
    noPhone = await createCustomer(ctx, { name: 'Sem Telefone', nameSearch: 'sem telefone', phone: null });
    await ctx.prisma.messageTemplate.deleteMany();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('modelos: o admin cria e edita; os demais só leem os ativos; variável desconhecida e nome repetido são recusados', async () => {
    await sellerA.post('/message-templates').send({ name: 'Teste', body: 'Olá, {primeiro_nome}!' }).expect(403);
    await credentialer.get('/message-templates').expect(403);
    const created = await admin.post('/message-templates').send({ name: 'Sem pedido', body: 'Oi, {primeiro_nome}! Aqui é {vendedor}.', suggestion: 'NO_ORDER', sortOrder: 2 }).expect(201);
    await admin.post('/message-templates').send({ name: 'Sem pedido', body: 'Outro texto qualquer' }).expect(409);
    await admin.post('/message-templates').send({ name: 'Ruim', body: 'Olá {nome_inventado}' }).expect(422);
    await admin.post('/message-templates').send({ name: 'Lembrete', body: 'Falta o formulário: {link_formulario}', suggestion: 'FORM_REMINDER', sortOrder: 1 }).expect(201);
    await admin.post('/message-templates').send({ name: 'Fechado', body: 'Pedido {numero_pedido}: {produto} por {valor}, {condicao}.', suggestion: 'ORDER_CLOSED', isLocked: true, sortOrder: 3 }).expect(201);
    await admin.post('/message-templates').send({ name: 'Rascunho', body: 'Texto em rascunho', isActive: false }).expect(201);

    const seen = await sellerA.get('/message-templates').expect(200);
    expect(seen.body.items.map((i: any) => i.name)).toEqual(['Lembrete', 'Sem pedido', 'Fechado']);
    const sellerAll = await sellerA.get('/message-templates?includeInactive=true').expect(200);
    expect(sellerAll.body.items).toHaveLength(3);
    const adminAll = await admin.get('/message-templates?includeInactive=true').expect(200);
    expect(adminAll.body.items).toHaveLength(4);

    const patched = await admin.patch(`/message-templates/${created.body.id}`).send({ body: 'Oi, {primeiro_nome}! Sou {vendedor} do {evento}.' }).expect(200);
    expect(patched.body.body).toContain('{evento}');
    await admin.patch(`/message-templates/${created.body.id}`).send({}).expect(422);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'template.updated', entityId: created.body.id } })).toBe(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'template.created' } })).toBe(4);
  });

  it('sem pedido: sugere o modelo "sem pedido" no topo, com a prévia preenchida e o link wa.me', async () => {
    const compose = await sellerA.get(`/participants/${withPhone.id}/whatsapp`).expect(200);
    expect(compose.body.recipient).toMatchObject({ firstName: 'Marina', phone: '5511998123344' });
    expect(compose.body.orderId).toBeNull();
    const [first] = compose.body.templates;
    expect(first).toMatchObject({ name: 'Sem pedido', isSuggested: true, whenLabel: 'Sugerido agora' });
    expect(first.renderedText).toBe('Oi, Marina! Sou Pedro L. do Evento Teste.');
    expect(first.waUrl).toBe(`https://wa.me/5511998123344?text=${encodeURIComponent(first.renderedText)}`);
    const reminder = compose.body.templates.find((t: any) => t.name === 'Lembrete');
    expect(reminder.missingVariables).toEqual(['link_formulario']);
    expect(compose.body.templates.map((t: any) => t.name)).not.toContain('Rascunho');
  });

  it('sem telefone válido: waUrl nulo (a tela pede para corrigir)', async () => {
    const compose = await sellerA.get(`/participants/${noPhone.id}/whatsapp`).expect(200);
    expect(compose.body.recipient.phone).toBeNull();
    expect(compose.body.templates.every((t: any) => t.waUrl === null)).toBe(true);
    await sellerA.post('/whatsapp-contacts').send({ customerId: noPhone.id }).expect(400);
  });

  it('pedido fechado há mais de 30 min sem formulário: sugere o lembrete, com o link do formulário', async () => {
    const product = await ctx.prisma.product.create({
      data: { eventId, name: 'Produto Teste', cashPriceCents: 1_500_000, installmentPriceCents: 1_800_000, maxInstallments: 6, seats: 12, validUntil: new Date('2026-11-21T20:00:00Z') },
    });
    const nonce = randomBytes(16);
    const issued = ctx.app.get(OrderFormTokenService);
    const order = await ctx.prisma.order.create({
      data: {
        eventId, customerId: withPhone.id, channel: 'SELLER', status: 'CLOSED', sellerId: sellerAId, createdById: sellerAId,
        subtotalCents: 1_500_000, totalCents: 1_500_000, closedAt: new Date(Date.now() - 60 * 60_000), formNonce: nonce,
        formTokenHash: 'a'.repeat(64),
        items: { create: { productId: product.id, condition: 'CASH', unitPriceCents: 1_500_000 } },
      },
    });
    const compose = await sellerA.get(`/participants/${withPhone.id}/whatsapp`).expect(200);
    expect(compose.body.orderId).toBe(order.id);
    expect(compose.body.templates[0]).toMatchObject({ name: 'Lembrete', isSuggested: true });
    expect(compose.body.templates[0].renderedText).toBe(`Falta o formulário: ${issued.urlFor(order.id, nonce)}`);
    expect(compose.body.templates[0].renderedText).toContain('/formulario#');
    const closed = compose.body.templates.find((t: any) => t.name === 'Fechado');
    expect(closed).toMatchObject({ isLocked: true });
    expect(closed.renderedText).toMatch(/Pedido \d+: Produto Teste por R\$\s?15\.000(,00)?, à vista\./);
  });

  it('escopo: outro vendedor não vê o pedido alheio (nem por orderId)', async () => {
    const order = await ctx.prisma.order.findFirstOrThrow({ where: { customerId: withPhone.id } });
    await sellerB.get(`/participants/${withPhone.id}/whatsapp?orderId=${order.id}`).expect(403);
    const compose = await sellerB.get(`/participants/${withPhone.id}/whatsapp`).expect(200);
    expect(compose.body.orderId).toBeNull();
    expect(JSON.stringify(compose.body)).not.toContain('/formulario#');
    await admin.get(`/participants/${withPhone.id}/whatsapp?orderId=${order.id}`).expect(200);
    await sellerA.get(`/participants/${noPhone.id}/whatsapp?orderId=${order.id}`).expect(404);
    await credentialer.get(`/participants/${withPhone.id}/whatsapp`).expect(403);
  });

  it('registra o envio e mostra o último contato', async () => {
    const template = await ctx.prisma.messageTemplate.findFirstOrThrow({ where: { name: 'Lembrete' } });
    const created = await sellerA.post('/whatsapp-contacts').send({ customerId: withPhone.id, templateId: template.id }).expect(201);
    expect(created.body.id).toBeTruthy();
    const row = await ctx.prisma.whatsappContact.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(row).toMatchObject({ phoneUsed: '5511998123344', userId: sellerAId });
    const compose = await sellerB.get(`/participants/${withPhone.id}/whatsapp`).expect(200);
    expect(compose.body.lastContact).toMatchObject({ byDisplayName: 'Pedro L.', templateName: 'Lembrete' });
    const order = await ctx.prisma.order.findFirstOrThrow({ where: { customerId: withPhone.id } });
    await sellerB.post('/whatsapp-contacts').send({ customerId: withPhone.id, orderId: order.id }).expect(403);
    await sellerB.post('/whatsapp-contacts').send({ customerId: withPhone.id, templateId: '0197a000-0000-7000-8000-000000000000' }).expect(404);
    await credentialer.post('/whatsapp-contacts').send({ customerId: withPhone.id }).expect(403);
  });
});
