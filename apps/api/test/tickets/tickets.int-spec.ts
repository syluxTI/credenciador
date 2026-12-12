/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- o corpo das respostas do supertest é `any` */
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

describe('ingressos (administração)', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let credentialer: TestClient;
  let staffId: string;
  let eventId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    staffId = c.user.id;
    credentialer = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    eventId = (await createEvent(ctx)).id;
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('credenciador -> 403 em todas as rotas', async () => {
    const { ticket } = await createTicket(ctx);
    await credentialer.get('/tickets').expect(403);
    await credentialer.get(`/tickets/${ticket.id}`).expect(403);
    await credentialer.post(`/tickets/${ticket.id}/revoke`).send({ reason: 'teste' }).expect(403);
    await credentialer.post(`/tickets/${ticket.id}/restore`).expect(403);
    await credentialer.post(`/tickets/${ticket.id}/reissue`).expect(403);
  });

  it('lista com busca, filtros, ordenação e paginação', async () => {
    const cat = await createCategory(ctx, { id: eventId }, 'VIP');
    const customer = await createCustomer(ctx, { name: 'João Pêra', nameSearch: 'joao pera', document: '11144477735' });
    const t1 = await createTicket(ctx, { customer, category: cat, source: 'EDUZZ', externalOrderId: 'PED-777', externalTicketId: 'EXT-ABC-1', digital: true });
    await createTicket(ctx, { status: 'REVOKED' });
    await createTicket(ctx, { status: 'VALIDATED' });

    const ids = async (qs: string): Promise<string[]> =>
      (await admin.get(`/tickets?${qs}`).expect(200)).body.items.map((i: { id: string }) => i.id);
    expect(await ids('search=joao')).toEqual([t1.ticket.id]);
    expect(await ids('search=111.444')).toEqual([t1.ticket.id]);
    expect(await ids('search=ped-777')).toEqual([t1.ticket.id]);
    expect(await ids('search=ext-abc')).toEqual([t1.ticket.id]);
    expect(await ids(`categoryId=${cat.id}`)).toEqual([t1.ticket.id]);
    expect(await ids('source=EDUZZ')).toEqual([t1.ticket.id]);
    expect(await ids('digital=true')).toEqual([t1.ticket.id]);
    const revoked = await admin.get('/tickets?status=REVOKED').expect(200);
    expect(revoked.body.items.every((i: { status: string }) => i.status === 'REVOKED')).toBe(true);
    const full = await admin.get('/tickets?pageSize=100').expect(200);
    expect(JSON.stringify(full.body)).not.toContain('11144477735');
    const item = full.body.items.find((i: { id: string }) => i.id === t1.ticket.id);
    expect(item.customer.documentMasked).toBe('***.444.777-**');
    expect(item.category).toBe('VIP');

    const asc = await admin.get('/tickets?sort=customerName&direction=asc&pageSize=100').expect(200);
    const names = asc.body.items.map((i: { customer: { name: string } }) => i.customer.name);
    expect(names).toEqual([...names].sort((x: string, y: string) => x.localeCompare(y, 'pt')));
    const p1 = await admin.get('/tickets?pageSize=2&page=1').expect(200);
    expect(p1.body.items).toHaveLength(2);
    expect(p1.body.total).toBeGreaterThanOrEqual(4);
    await admin.get('/tickets?status=XYZ').expect(422);
  });

  it('revogar, restaurar e regras de estado', async () => {
    const { ticket } = await createTicket(ctx);
    await admin.post(`/tickets/${ticket.id}/revoke`).send({}).expect(422);
    const revoked = await admin.post(`/tickets/${ticket.id}/revoke`).send({ reason: 'Pagamento estornado' }).expect(200);
    expect(revoked.body.status).toBe('REVOKED');
    expect(revoked.body.revokedReason).toBe('Pagamento estornado');
    const again = await admin.post(`/tickets/${ticket.id}/revoke`).send({ reason: 'de novo' }).expect(409);
    expect(again.body.code).toBe('TICKET_INVALID_STATE');
    await admin.post(`/tickets/${ticket.id}/reissue`).expect(409);
    const restored = await admin.post(`/tickets/${ticket.id}/restore`).expect(200);
    expect(restored.body.status).toBe('PENDING');
    expect(restored.body.revokedAt).toBeNull();
    await admin.post(`/tickets/${ticket.id}/restore`).expect(409);

    const used = await createTicket(ctx, { status: 'VALIDATED' });
    expect((await admin.post(`/tickets/${used.ticket.id}/revoke`).send({ reason: 'tentativa' }).expect(409)).body.code).toBe('TICKET_INVALID_STATE');
    await admin.post(`/tickets/${used.ticket.id}/restore`).expect(409);
    await admin.post('/tickets/00000000-0000-7000-8000-000000000000/restore').expect(404);

    const actions = (await ctx.prisma.auditLog.findMany({ where: { entityId: ticket.id } })).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['ticket.revoked', 'ticket.restored']));
  });

  it('reemitir troca token_hash e short_code_hash; exige credencial e PENDING', async () => {
    const { ticket, credential } = await createTicket(ctx, { digital: true });
    const semCredencial = await createTicket(ctx);
    await admin.post(`/tickets/${semCredencial.ticket.id}/reissue`).expect(409);
    const res = await admin.post(`/tickets/${ticket.id}/reissue`).expect(200);
    expect(res.body.tokenVersion).toBe(ticket.tokenVersion + 1);
    const after = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.tokenHash).not.toBe(ticket.tokenHash);
    expect(after.shortCodeHash).not.toBe(ticket.shortCodeHash);
    expect(after.tokenHash).not.toBe(ctx.tickets.hashToken(credential?.qrPayload ?? ''));
    expect(JSON.stringify(res.body)).not.toContain('CRD1');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'ticket.reissued', entityId: ticket.id } })).toBe(1);
  });

  it('detalhe traz tentativas de validação', async () => {
    const { ticket } = await createTicket(ctx, { status: 'VALIDATED' });
    await ctx.prisma.ticketValidation.create({
      data: { ticketId: ticket.id, eventId: ticket.eventId, eventDay: new Date('2026-11-20T00:00:00Z'), validatedById: staffId, outcome: 'APPROVED', method: 'SHORT_CODE' },
    });
    const res = await admin.get(`/tickets/${ticket.id}`).expect(200);
    expect(res.body.validations).toHaveLength(1);
    expect(res.body.validatedByName).toBeTruthy();
    expect(res.body.event.id).toBe(ticket.eventId);
  });

  it('corrida: revogar x validar nunca resulta em VALIDATED + REVOKED', async () => {
    for (let i = 0; i < 8; i++) {
      const { ticket } = await createTicket(ctx);
      const validate = ctx.prisma.ticket.updateMany({
        where: { id: ticket.id, status: 'PENDING' },
        data: { status: 'VALIDATED', validatedAt: new Date() },
      });
      const revoke = admin.post(`/tickets/${ticket.id}/revoke`).send({ reason: 'corrida' });
      const [v, r] = await Promise.all([validate, revoke]);
      const final = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
      expect(['VALIDATED', 'REVOKED']).toContain(final.status);
      if (final.status === 'VALIDATED') {
        expect(v.count).toBe(1);
        expect(r.status).toBe(409);
        expect(final.revokedAt).toBeNull();
      } else {
        expect(v.count).toBe(0);
        expect(r.status).toBe(200);
      }
    }
  });
});
