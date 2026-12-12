/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { randomUUID } from 'node:crypto';
import { BADGE_LABEL_BATCH_MAX } from '@credenciador/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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

const DAY1 = new Date('2026-11-20T15:00:00.000Z');

describe('etiqueta do crachá', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let cred: TestClient;
  let credId: string;
  let seller: TestClient;
  let vip: { id: string; name: string };
  let other: { id: string };

  const print = (c: TestClient, ticketIds: string[], kind = 'REPRINT', extra: object = {}) =>
    c.post('/badge-labels/prints').send({ kind, ticketIds, clientRequestId: randomUUID(), ...extra });

  beforeAll(async () => {
    ctx = await createTestApp();
    const event = await createEvent(ctx, {
      timezone: 'America/Sao_Paulo',
      days: [new Date('2026-11-20T00:00:00.000Z'), new Date('2026-11-21T00:00:00.000Z')],
    });
    vip = await createCategory(ctx, event, 'VIP');
    const a = await createStaffUser(ctx, 'ADMIN');
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    const s = await createStaffUser(ctx, 'SELLER');
    credId = c.user.id;
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    cred = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    seller = await loginAs(ctx, { identifier: s.user.email, password: s.password });
    const otherEvent = await ctx.prisma.event.create({
      data: { name: 'Outro evento', slug: `outro-${randomUUID()}`, timezone: 'America/Sao_Paulo', days: [new Date('2026-12-01T00:00:00.000Z')], isDefault: false } as never,
    });
    other = (await createTicket(ctx, { event: otherEvent, digital: true })).ticket;
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('GET: perfis, emite a credencial que faltava, tier, nome e contagem', async () => {
    const customer = await createCustomer(ctx, { name: 'Maria da Silva' });
    const { ticket } = await createTicket(ctx, { customer, category: vip });
    expect(ticket.digitalIssuedAt).toBeNull();
    await seller.get(`/badge-labels/tickets/${ticket.id}`).expect(403);
    const res = await cred.get(`/badge-labels/tickets/${ticket.id}`).expect(200);
    expect(res.body).toMatchObject({ ticketId: ticket.id, name: 'Maria da Silva', tier: 'VIP', category: 'VIP', printCount: 0, lastPrintedAt: null });
    expect(res.body.qrPayload).toMatch(/^CRD1:/);
    expect((await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).digitalIssuedAt).not.toBeNull();
    const again = await admin.get(`/badge-labels/tickets/${ticket.id}`).expect(200);
    expect(again.body.qrPayload).toBe(res.body.qrPayload);
  });

  it('GET: 404 de outro evento ou inexistente; 409 revogado', async () => {
    await cred.get(`/badge-labels/tickets/${other.id}`).expect(404);
    await cred.get(`/badge-labels/tickets/${randomUUID()}`).expect(404);
    const { ticket } = await createTicket(ctx, { status: 'REVOKED' });
    const res = await cred.get(`/badge-labels/tickets/${ticket.id}`).expect(409);
    expect(res.body.code).toBe('TICKET_INVALID_STATE');
  });

  it('POST prints: perfis, BATCH só admin, 404 de outro evento, idempotência e auditoria sem QR', async () => {
    const { ticket } = await createTicket(ctx, { digital: true });
    await seller.post('/badge-labels/prints').send({ kind: 'REPRINT', ticketIds: [ticket.id], clientRequestId: randomUUID() }).expect(403);
    await print(cred, [ticket.id], 'BATCH').expect(403);
    await print(cred, [ticket.id, other.id]).expect(404);
    expect(await ctx.prisma.badgeLabelPrint.count({ where: { ticketId: ticket.id } })).toBe(0);

    const requestId = randomUUID();
    const body = { kind: 'REPRINT', ticketIds: [ticket.id], clientRequestId: requestId };
    const first = await cred.post('/badge-labels/prints').send(body).expect(201);
    expect(first.body).toMatchObject({ recorded: 1, replayed: false, items: [{ ticketId: ticket.id, printCount: 1 }] });
    const second = await cred.post('/badge-labels/prints').send(body).expect(201);
    expect(second.body).toMatchObject({ replayed: true, items: [{ ticketId: ticket.id, printCount: 1 }] });
    expect(await ctx.prisma.badgeLabelPrint.count({ where: { ticketId: ticket.id } })).toBe(1);
    const third = await print(admin, [ticket.id], 'BATCH').expect(201);
    expect(third.body.items[0].printCount).toBe(2);
    expect((await cred.get(`/badge-labels/tickets/${ticket.id}`).expect(200)).body.printCount).toBe(2);

    const logs = await ctx.prisma.auditLog.findMany({ where: { action: 'checkin.label_printed' } });
    expect(logs.length).toBeGreaterThanOrEqual(2);
    const dump = JSON.stringify(logs);
    expect(dump).not.toContain('CRD1');
    expect(dump).toContain('REPRINT');
  });

  it('POST prints: kind CHECKIN liga ao check-in aprovado de hoje; validationId de outro ingresso → 422', async () => {
    const { ticket } = await createTicket(ctx, { digital: true });
    const { ticket: t2 } = await createTicket(ctx, { digital: true });
    vi.useFakeTimers({ toFake: ['Date'], now: DAY1 });
    const validation = await ctx.prisma.ticketValidation.create({
      data: { ticketId: ticket.id, eventId: ticket.eventId, eventDay: new Date('2026-11-20T00:00:00Z'), validatedById: credId, outcome: 'APPROVED', method: 'MANUAL_SEARCH', requestId: randomUUID() },
    });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    const client = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    await print(client, [ticket.id], 'CHECKIN').expect(201);
    expect((await ctx.prisma.badgeLabelPrint.findFirstOrThrow({ where: { ticketId: ticket.id } })).validationId).toBe(validation.id);
    await print(client, [t2.id], 'CHECKIN').expect(201);
    expect((await ctx.prisma.badgeLabelPrint.findFirstOrThrow({ where: { ticketId: t2.id } })).validationId).toBeNull();
    const bad = await print(client, [t2.id], 'CHECKIN', { validationId: validation.id }).expect(422);
    expect(bad.body.code).toBe('VALIDATION_ERROR');
    await print(client, [ticket.id], 'REPRINT', { validationId: validation.id }).expect(201);
  });

  it('POST batch: só admin, por categoria e por ids, ignora revogados, onlyNotPrinted, ordena por nome e limita', async () => {
    const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
    const cat = await createCategory(ctx, event, 'Gold');
    const mk = async (name: string, status: 'PENDING' | 'REVOKED' = 'PENDING') =>
      (await createTicket(ctx, { customer: await createCustomer(ctx, { name }), category: cat, status })).ticket;
    const zeca = await mk('Zeca Lote');
    const ana = await mk('Ana Lote');
    await mk('Bia Revogada', 'REVOKED');
    await cred.post('/badge-labels/batch').send({ categoryId: cat.id }).expect(403);

    const byCat = await admin.post('/badge-labels/batch').send({ categoryId: cat.id }).expect(200);
    expect(byCat.body.total).toBe(2);
    expect(byCat.body.items.map((i: { name: string }) => i.name)).toEqual(['Ana Lote', 'Zeca Lote']);
    expect(byCat.body.items[0]).toMatchObject({ tier: 'GOLD', printCount: 0 });
    expect(byCat.body.items.every((i: { qrPayload: string }) => i.qrPayload.startsWith('CRD1:'))).toBe(true);
    expect(await ctx.prisma.badgeLabelPrint.count({ where: { ticketId: { in: [zeca.id, ana.id] } } })).toBe(0);

    await print(admin, [ana.id], 'BATCH').expect(201);
    const fresh = await admin.post('/badge-labels/batch').send({ categoryId: cat.id, onlyNotPrinted: true }).expect(200);
    expect(fresh.body.items.map((i: { name: string }) => i.name)).toEqual(['Zeca Lote']);
    const byIds = await admin.post('/badge-labels/batch').send({ ticketIds: [zeca.id, ana.id, other.id] }).expect(200);
    expect(byIds.body.total).toBe(2);
    expect(byIds.body.items[0].printCount).toBe(1);
    await admin.post('/badge-labels/batch').send({ ticketIds: [zeca.id], categoryId: cat.id }).expect(422);
    // cada lote gerado fica auditado, sem o conteúdo do QR
    const batchLogs = await ctx.prisma.auditLog.findMany({ where: { action: 'checkin.label_batch_generated' } });
    expect(batchLogs.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(batchLogs)).not.toContain('CRD1:');
  });
  it('POST prints: reenvios simultâneos do mesmo clientRequestId gravam uma vez só', async () => {
    const { ticket } = await createTicket(ctx, { digital: true });
    const body = { kind: 'REPRINT', ticketIds: [ticket.id], clientRequestId: randomUUID() };
    const responses = await Promise.all([1, 2, 3].map(() => cred.post('/badge-labels/prints').send(body)));
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(responses.filter((r) => r.body.replayed === false)).toHaveLength(1);
    expect(await ctx.prisma.badgeLabelPrint.count({ where: { ticketId: ticket.id } })).toBe(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'checkin.label_printed', entityId: ticket.id } })).toBe(1);
  });

  it('POST prints: "hoje" é o dia no fuso do evento (22h30 em São Paulo ainda é o dia 20)', async () => {
    const { ticket } = await createTicket(ctx, { digital: true });
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-21T01:30:00.000Z') });
    const validation = await ctx.prisma.ticketValidation.create({
      data: { ticketId: ticket.id, eventId: ticket.eventId, eventDay: new Date('2026-11-20T00:00:00Z'), validatedById: credId, outcome: 'APPROVED', method: 'MANUAL_SEARCH', requestId: randomUUID() },
    });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    const client = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    await print(client, [ticket.id], 'CHECKIN').expect(201);
    expect((await ctx.prisma.badgeLabelPrint.findFirstOrThrow({ where: { ticketId: ticket.id } })).validationId).toBe(validation.id);
  });

  it('limite do lote: mais de BADGE_LABEL_BATCH_MAX ingressos → 422', async () => {
    const ids = Array.from({ length: BADGE_LABEL_BATCH_MAX + 1 }, () => randomUUID());
    await admin.post('/badge-labels/batch').send({ ticketIds: ids }).expect(422);
    await print(admin, ids, 'BATCH').expect(422);
  });
});
