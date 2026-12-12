/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- o corpo das respostas do supertest é `any` */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCategory, createCustomer, createEvent, createStaffUser, createTestApp, createTicket, loginAs, type TestApp, type TestClient } from './helpers/index.js';
import { startOfDayInZone } from '../src/modules/events/event-reset.service.js';

const DAY = 86_400_000;
const day = (offset: number): Date => new Date(new Date(Date.now() + offset * DAY).toISOString().slice(0, 10) + 'T00:00:00Z');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

describe('reset para o evento real', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let leader: TestClient;
  let adminId: string;
  let eventId: string;
  let baseline: Date;
  let before: Date;
  const ref: Record<string, string> = {};

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    adminId = a.user.id;
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const l = await createStaffUser(ctx, 'LEADER');
    leader = await loginAs(ctx, { identifier: l.user.email, password: l.password });
    baseline = new Date(Date.now() - 3_600_000);
    before = new Date(baseline.getTime() - 60_000);
    const event = await createEvent(ctx, { days: [day(3), day(4)], goalWindowStart: day(-30), goalWindowEnd: day(30), resetBaselineAt: baseline });
    eventId = event.id;
    const p = ctx.prisma;
    const category = await createCategory(ctx, event);
    const product = await p.product.create({ data: { eventId, name: 'Produto Reset', cashPriceCents: 1000 } });

    // Equipe criada depois do ponto (deve ficar, com perfil e status).
    const staff = await createStaffUser(ctx, ['SELLER', 'CREDENTIALER']);
    ref.staffId = staff.user.id;
    const noRole = await p.user.create({ data: { name: 'Prestador Sem Perfil', displayName: 'Prestador S.', roles: [], status: 'BLOCKED', blockedAt: new Date(), cpf: '52998224725' } });
    ref.noRoleId = noRole.id;

    // ANTIGOS (criados antes do ponto)
    const old1 = await createTicket(ctx, { event, category });
    const old2 = await createTicket(ctx, { event, category });
    const old3 = await createTicket(ctx, { event, category });
    const old4 = await createTicket(ctx, { event, category, status: 'REVOKED' });
    const old5 = await createTicket(ctx, { event, category, status: 'REVOKED' });
    const olds = [old1, old2, old3, old4, old5];
    await p.ticket.updateMany({ where: { id: { in: olds.map((o) => o.ticket.id) } }, data: { createdAt: before } });
    await p.customer.updateMany({ where: { id: { in: olds.map((o) => o.customer.id) } }, data: { createdAt: before } });
    ref.old1 = old1.ticket.id; ref.old2 = old2.ticket.id; ref.old3 = old3.ticket.id; ref.old4 = old4.ticket.id; ref.old5 = old5.ticket.id;
    await p.ticket.update({ where: { id: old1.ticket.id }, data: { status: 'VALIDATED', validatedAt: before } });
    await p.ticketValidation.create({ data: { ticketId: old1.ticket.id, eventId, eventDay: day(3), validatedById: staff.user.id, outcome: 'APPROVED', method: 'QR_NATIVE', createdAt: before } });
    // dia 2 do old1 (depois do ponto): sai; o ingresso continua validado pelo dia 1
    await p.ticketValidation.create({ data: { ticketId: old1.ticket.id, eventId, eventDay: day(4), validatedById: staff.user.id, outcome: 'APPROVED', method: 'QR_NATIVE' } });
    // old2: validado só depois do ponto: volta a pendente
    await p.ticketValidation.create({ data: { ticketId: old2.ticket.id, eventId, eventDay: day(3), validatedById: staff.user.id, outcome: 'APPROVED', method: 'MANUAL_SEARCH' } });
    await p.ticket.update({ where: { id: old2.ticket.id }, data: { status: 'VALIDATED', validatedAt: new Date() } });
    // old3: revogado depois do ponto: volta a pendente
    await p.ticket.update({ where: { id: old3.ticket.id }, data: { status: 'REVOKED', revokedAt: new Date(), revokedReason: 'teste', revokedById: adminId } });
    // old4: revogado antes do ponto: continua revogado
    await p.ticket.update({ where: { id: old4.ticket.id }, data: { revokedAt: before } });
    // old5: revogado antes do ponto, restaurado e revogado de novo depois dele: estado do ponto incerto, fica revogado
    await p.ticket.update({ where: { id: old5.ticket.id }, data: { revokedAt: new Date() } });
    await p.auditLog.create({ data: { action: 'ticket.restored', outcome: 'SUCCESS', entityType: 'ticket', entityId: old5.ticket.id, eventId } });
    await p.badgeLabelPrint.create({ data: { ticketId: old2.ticket.id, eventId, kind: 'CHECKIN', printedById: staff.user.id, clientRequestId: randomUUID() } });
    await p.badgeLabelPrintJob.create({ data: { eventId, ticketId: old2.ticket.id, kind: 'REPRINT', requestedById: staff.user.id, clientRequestId: randomUUID() } });
    await p.checkinIncident.create({ data: { eventId, eventDay: day(3), kind: 'INVALID_QR', reportedById: staff.user.id } });
    // contato de participante antigo: WhatsApp trocado ANTES do ponto (fica) e e-mail/WhatsApp trocados depois (voltam)
    const phoneAt = new Date(before.getTime() - 60_000);
    await p.customerContactChange.create({ data: { customerId: old2.customer.id, field: 'PHONE', previousValue: '11911110000', newValue: '11922220000', source: 'FORM', createdAt: phoneAt } });
    await p.customer.update({ where: { id: old2.customer.id }, data: { email: 'novo@exemplo.test', phone: '11999990000', phoneChangedAt: new Date(), phoneChangedById: null } });
    await p.customerContactChange.create({ data: { customerId: old2.customer.id, field: 'EMAIL', previousValue: old2.customer.email, newValue: 'novo@exemplo.test', source: 'FORM' } });
    await p.customerContactChange.create({ data: { customerId: old2.customer.id, field: 'PHONE', previousValue: '11922220000', newValue: '11999990000', source: 'FORM' } });
    ref.old2Email = old2.customer.email as string;
    ref.phoneAt = phoneAt.toISOString();
    // old3: e-mail editado no cadastro (sem histórico) ANTES da troca pelo formulário: valor do ponto desconhecido, fica
    await p.auditLog.create({ data: { action: 'customer.updated', outcome: 'SUCCESS', entityType: 'customer', entityId: old3.customer.id, occurredAt: new Date(Date.now() - 5_000), metadata: { fields: ['email'] } } });
    await p.customer.update({ where: { id: old3.customer.id }, data: { email: 'form@exemplo.test' } });
    await p.customerContactChange.create({ data: { customerId: old3.customer.id, field: 'EMAIL', previousValue: 'cadastro@exemplo.test', newValue: 'form@exemplo.test', source: 'FORM' } });
    ref.old3Customer = old3.customer.id;

    // Pedido antigo pago (R$ 20,00) que sustenta o marco A
    const oldOrder = await p.order.create({
      data: { eventId, customerId: old1.customer.id, channel: 'CASHIER', status: 'PAID', createdById: staff.user.id, subtotalCents: 2000, totalCents: 2000, paidAt: before, closedAt: before, createdAt: before, updatedAt: before, items: { create: { productId: product.id, condition: 'CASH', unitPriceCents: 2000, createdAt: before } } },
    });
    ref.oldOrder = oldOrder.id;
    // Pedido antigo (fechado antes do ponto) pago DEPOIS do ponto: fica inteiro, com o pagamento e o comprovante
    const oldOrder2 = await p.order.create({
      data: { eventId, customerId: old4.customer.id, channel: 'CASHIER', status: 'CLOSED', createdById: staff.user.id, subtotalCents: 500, totalCents: 500, closedAt: before, createdAt: before, updatedAt: before, items: { create: { productId: product.id, condition: 'CASH', unitPriceCents: 500, createdAt: before } } },
    });
    ref.oldOrder2 = oldOrder2.id;
    const oldFile = await p.storedFile.create({ data: { purpose: 'PAYMENT_RECEIPT', mimeType: 'image/png', sizeBytes: PNG.length, sha256: 'c'.repeat(64), content: PNG, uploadedById: staff.user.id } });
    ref.oldFile = oldFile.id;
    await p.payment.create({ data: { orderId: oldOrder2.id, method: 'PIX', amountCents: 500, receiptFileId: oldFile.id, registeredById: staff.user.id, clientRequestId: randomUUID() } });
    await p.order.update({ where: { id: oldOrder2.id }, data: { status: 'PAID', paidAt: new Date() } });
    const mA = await p.goalMilestone.create({ data: { eventId, amountCents: 1500, prize: 'A', reachedAt: new Date(), reachedPaidCents: 1500 } });
    const mB = await p.goalMilestone.create({ data: { eventId, amountCents: 900_000, prize: 'B', reachedAt: new Date(), reachedPaidCents: 900_000 } });
    // C: atingido ANTES do ponto (depois caiu por cancelamento): não é desfeito pelo reset
    const mC = await p.goalMilestone.create({ data: { eventId, amountCents: 100_000, prize: 'C', reachedAt: before, reachedPaidCents: 100_000 } });
    ref.mA = mA.id; ref.mB = mB.id; ref.mC = mC.id;
    await p.notice.create({ data: { eventId, kind: 'ANNOUNCEMENT', body: 'aviso antigo', sentAt: before, createdAt: before } });

    // NOVOS (depois do ponto)
    const fresh = await createTicket(ctx, { event, category });
    ref.freshTicket = fresh.ticket.id; ref.freshCustomer = fresh.customer.id;
    const order = await p.order.create({
      data: { eventId, customerId: fresh.customer.id, ticketId: fresh.ticket.id, channel: 'SELLER', status: 'PAID', sellerId: staff.user.id, createdById: staff.user.id, subtotalCents: 900_000, totalCents: 900_000, paidAt: new Date(), closedAt: new Date(), items: { create: { productId: product.id, condition: 'CASH', unitPriceCents: 900_000 } } },
    });
    ref.order = order.id;
    const file = await p.storedFile.create({ data: { purpose: 'PAYMENT_RECEIPT', mimeType: 'image/png', sizeBytes: PNG.length, sha256: 'a'.repeat(64), content: PNG, uploadedById: staff.user.id } });
    ref.file = file.id;
    await p.payment.create({ data: { orderId: order.id, method: 'PIX', amountCents: 900_000, receiptFileId: file.id, registeredById: staff.user.id, clientRequestId: randomUUID() } });
    // comprovante enviado sem chegar a registrar o pagamento
    const orphan = await p.storedFile.create({ data: { purpose: 'PAYMENT_RECEIPT', mimeType: 'image/png', sizeBytes: PNG.length, sha256: 'd'.repeat(64), content: PNG, uploadedById: staff.user.id } });
    ref.orphan = orphan.id;
    await p.discountRequest.create({ data: { orderId: order.id, requestedById: staff.user.id, percentBps: 500, reason: 'teste' } });
    await p.whatsappContact.create({ data: { customerId: fresh.customer.id, userId: staff.user.id, orderId: order.id, phoneUsed: '5511999990000' } });
    await p.notice.create({ data: { eventId, kind: 'SALE', body: 'venda', sentAt: new Date(), metadata: { orderId: order.id } } });
    await p.assistantMessage.create({ data: { userId: staff.user.id, role: 'USER', content: 'oi' } });
    await p.ticketValidation.create({ data: { ticketId: fresh.ticket.id, eventId, eventDay: day(3), validatedById: staff.user.id, outcome: 'APPROVED', method: 'QR_NATIVE' } });
    await p.import.create({ data: { eventId, uploadedById: adminId, fileName: 'x.csv', fileType: 'CSV', fileSizeBytes: 1, fileSha256: 'b'.repeat(64) } });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('startOfDayInZone respeita o fuso do evento', () => {
    expect(startOfDayInZone('2026-11-20', 'America/Sao_Paulo').toISOString()).toBe('2026-11-20T03:00:00.000Z');
    expect(startOfDayInZone('2026-11-20', 'UTC').toISOString()).toBe('2026-11-20T00:00:00.000Z');
  });

  it('só ADMIN acessa; confirmação errada é recusada', async () => {
    await leader.get('/events/current/reset').expect(403);
    await leader.post('/events/current/reset').send({ confirm: 'RESETAR' }).expect(403);
    await leader.put('/events/current/reset-baseline').send({ confirm: 'MARCAR' }).expect(403);
    await admin.post('/events/current/reset').send({ confirm: 'resetar' }).expect(422);
    await admin.post('/events/current/reset').send({}).expect(422);
    await admin.put('/events/current/reset-baseline').send({ confirm: 'RESETAR' }).expect(422);
    expect(await ctx.prisma.order.count()).toBe(3);
  });

  it('prévia conta o que será apagado e revertido', async () => {
    const res = await admin.get('/events/current/reset').expect(200);
    expect(res.body.allowed).toBe(true);
    expect(res.body.canMarkBaseline).toBe(true);
    expect(res.body.baselineAt).toBe(baseline.toISOString());
    expect(res.body.preview).toEqual({ orders: 1, orderItems: 1, payments: 1, receiptFiles: 2, discountRequests: 1, cancellationRequests: 0, validations: 3, notices: 1, tickets: 1, customers: 1, ticketsReverted: 2, ticketsUnrevoked: 1, customersContactReverted: 1, milestonesReopened: 1, imports: 1, labelPrints: 1, printJobs: 1, incidents: 1, whatsappContacts: 1, assistantMessages: 1, contactChanges: 2, oldOrdersKept: 1, oldTicketsKept: 1, oldCustomersKept: 1 });
  });

  it('reset apaga só o posterior, reverte os antigos e preserva a equipe', async () => {
    const p = ctx.prisma;
    const res = await admin.post('/events/current/reset').send({ confirm: 'RESETAR' }).expect(201);
    expect(res.body.counts.orders).toBe(1);

    // Apagados
    expect(await p.order.findUnique({ where: { id: ref.order } })).toBeNull();
    expect(await p.orderItem.count()).toBe(2);
    expect(await p.payment.count()).toBe(1); // o do pedido antigo fica
    expect(await p.storedFile.findUnique({ where: { id: ref.file } })).toBeNull();
    expect(await p.storedFile.findUnique({ where: { id: ref.orphan } })).toBeNull();
    expect(await p.storedFile.findUnique({ where: { id: ref.oldFile } })).not.toBeNull();
    expect(await p.order.findUniqueOrThrow({ where: { id: ref.oldOrder2 } })).toMatchObject({ status: 'PAID' });
    expect(await p.discountRequest.count()).toBe(0);
    expect(await p.whatsappContact.count()).toBe(0);
    expect(await p.assistantMessage.count()).toBe(0);
    expect(await p.import.count()).toBe(0);
    expect(await p.badgeLabelPrint.count()).toBe(0);
    expect(await p.badgeLabelPrintJob.count()).toBe(0);
    expect(await p.checkinIncident.count()).toBe(0);
    // ficam: a troca anterior ao ponto (old2) e a de quem não pôde ser revertido (old3)
    expect(await p.customerContactChange.count()).toBe(2);
    expect(await p.ticket.findUnique({ where: { id: ref.freshTicket } })).toBeNull();
    expect(await p.customer.findUnique({ where: { id: ref.freshCustomer } })).toBeNull();
    expect(await p.notice.count()).toBe(1); // sobra o aviso antigo
    expect(await p.ticketValidation.count()).toBe(1); // só o check-in anterior ao ponto

    // Mantidos: pedido antigo, ingressos e participantes antigos
    expect(await p.order.findUnique({ where: { id: ref.oldOrder } })).not.toBeNull();
    expect(await p.ticket.count()).toBe(5);

    // Revertidos
    const old1 = await p.ticket.findUniqueOrThrow({ where: { id: ref.old1 } });
    expect(old1.status).toBe('VALIDATED');
    expect(old1.validatedAt?.toISOString()).toBe(before.toISOString());
    const old2 = await p.ticket.findUniqueOrThrow({ where: { id: ref.old2 }, include: { customer: true } });
    expect(old2.status).toBe('PENDING');
    expect(old2.validatedAt).toBeNull();
    expect(old2.customer.email).toBe(ref.old2Email);
    expect(old2.customer.phone).toBe('11922220000');
    expect(old2.customer.phoneChangedAt?.toISOString()).toBe(ref.phoneAt);
    expect(old2.customer.phoneChangedById).toBeNull();
    expect((await p.customer.findUniqueOrThrow({ where: { id: ref.old3Customer } })).email).toBe('form@exemplo.test');
    const old3 = await p.ticket.findUniqueOrThrow({ where: { id: ref.old3 } });
    expect(old3).toMatchObject({ status: 'PENDING', revokedAt: null, revokedReason: null, revokedById: null });
    expect((await p.ticket.findUniqueOrThrow({ where: { id: ref.old4 } })).status).toBe('REVOKED');
    expect((await p.ticket.findUniqueOrThrow({ where: { id: ref.old5 } })).status).toBe('REVOKED');

    // Marcos: A (R$ 15) segue atingido pelo pedido antigo, B reabre
    expect((await p.goalMilestone.findUniqueOrThrow({ where: { id: ref.mA } })).reachedAt).not.toBeNull();
    expect(await p.goalMilestone.findUniqueOrThrow({ where: { id: ref.mB } })).toMatchObject({ reachedAt: null, reachedPaidCents: null });
    expect((await p.goalMilestone.findUniqueOrThrow({ where: { id: ref.mC } })).reachedAt?.toISOString()).toBe(before.toISOString());

    // Equipe, perfis e status intactos
    const staff = await p.user.findUniqueOrThrow({ where: { id: ref.staffId } });
    expect(staff).toMatchObject({ roles: ['SELLER', 'CREDENTIALER'], status: 'ACTIVE' });
    expect(await p.user.findUniqueOrThrow({ where: { id: ref.noRoleId } })).toMatchObject({ roles: [], status: 'BLOCKED' });
    expect(await p.session.count()).toBeGreaterThan(0);

    // Auditoria só com contagens
    const audit = await p.auditLog.findFirstOrThrow({ where: { action: 'event.reset' } });
    expect(audit.actorUserId).toBe(adminId);
    expect(audit.metadata).toMatchObject({ orders: 1 });
  });

  it('segundo reset não encontra mais nada', async () => {
    const res = await admin.get('/events/current/reset').expect(200);
    expect(res.body.preview.orders).toBe(0);
    expect(res.body.preview.tickets).toBe(0);
  });

  it('PUT reset-baseline marca agora e audita; a prévia zera; o ponto não volta para trás', async () => {
    await ctx.prisma.event.update({ where: { id: eventId }, data: { resetBaselineAt: new Date(Date.now() + 60_000) } });
    const back = await admin.put('/events/current/reset-baseline').send({ confirm: 'MARCAR' }).expect(409);
    expect(back.body.message).toContain('anterior ao atual');
    await ctx.prisma.event.update({ where: { id: eventId }, data: { resetBaselineAt: baseline } });
    const res = await admin.put('/events/current/reset-baseline').send({ confirm: 'MARCAR' }).expect(200);
    const at = new Date(res.body.baselineAt).getTime();
    expect(Math.abs(at - Date.now())).toBeLessThan(10_000);
    expect((await ctx.prisma.event.findUniqueOrThrow({ where: { id: eventId } })).resetBaselineAt?.getTime()).toBe(at);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'event.reset_baseline_set' } })).toBe(1);
    const prev = await admin.get('/events/current/reset').expect(200);
    expect(prev.body.preview.tickets).toBe(0);
  });

  it('depois do início do evento: 409 no reset e no ponto de partida; prévia diz que não é permitido', async () => {
    const customer = await createCustomer(ctx);
    expect(customer.id).toBeTruthy();
    await ctx.prisma.event.update({ where: { id: eventId }, data: { days: [day(-1), day(0)] } });
    const prev = await admin.get('/events/current/reset').expect(200);
    expect(prev.body.allowed).toBe(false);
    expect(prev.body.canMarkBaseline).toBe(false);
    expect(prev.body.reason).toContain('antes do início');
    const r = await admin.post('/events/current/reset').send({ confirm: 'RESETAR' }).expect(409);
    expect(r.body.code).toBe('EVENT_RESET_NOT_ALLOWED');
    await admin.put('/events/current/reset-baseline').send({ confirm: 'MARCAR' }).expect(409);
    expect(await ctx.prisma.customer.findUnique({ where: { id: customer.id } })).not.toBeNull();
  });

  it('sem ponto de partida o reset não é permitido', async () => {
    await ctx.prisma.event.update({ where: { id: eventId }, data: { days: [day(3)], resetBaselineAt: null } });
    const prev = await admin.get('/events/current/reset').expect(200);
    expect(prev.body).toMatchObject({ baselineAt: null, allowed: false, canMarkBaseline: true });
    await admin.post('/events/current/reset').send({ confirm: 'RESETAR' }).expect(409);
    // sem ponto, marcar agora define o primeiro
    await admin.put('/events/current/reset-baseline').send({ confirm: 'MARCAR' }).expect(200);
    expect((await admin.get('/events/current/reset').expect(200)).body.allowed).toBe(true);
  });
});
