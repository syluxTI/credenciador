/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { randomUUID } from 'node:crypto';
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

describe('impressão remota, tela do ingresso e lista da porta', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let cred: TestClient;
  let credId: string;
  let cred2: TestClient;
  let pc: TestClient; // usuário do computador de impressão
  let pcId: string;
  let seller: TestClient;
  let vip: { id: string };

  const beat = (c: TestClient, stationId: string, name = 'Portão A') => c.put(`/badge-labels/stations/${stationId}`).send({ name });
  const job = (c: TestClient, ticketId: string, extra: object = {}) =>
    c.post('/badge-labels/print-jobs').send({ ticketId, stationId: null, kind: 'REPRINT', clientRequestId: randomUUID(), ...extra });
  const login = async (role: 'ADMIN' | 'CREDENTIALER' | 'SELLER') => {
    const u = await createStaffUser(ctx, role);
    return { client: await loginAs(ctx, { identifier: u.user.email, password: u.password }), id: u.user.id };
  };
  const offlineAll = () => ctx.prisma.printStation.updateMany({ data: { lastSeenAt: new Date(0) } });

  beforeAll(async () => {
    ctx = await createTestApp();
    const event = await createEvent(ctx, {
      timezone: 'America/Sao_Paulo',
      days: [new Date('2026-11-20T00:00:00.000Z'), new Date('2026-11-21T00:00:00.000Z')],
    });
    vip = await createCategory(ctx, event, 'VIP');
    admin = (await login('ADMIN')).client;
    ({ client: cred, id: credId } = await login('CREDENTIALER'));
    cred2 = (await login('CREDENTIALER')).client;
    ({ client: pc, id: pcId } = await login('CREDENTIALER'));
    seller = (await login('SELLER')).client;
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('impressoras do computador: o heartbeat informa as prontas, a lista mostra e o pedido leva a escolhida até quem imprime', async () => {
    await offlineAll();
    const s = randomUUID();
    await pc.put(`/badge-labels/stations/${s}`).send({ name: 'Portão P', printers: ['Impressora 1', 'Impressora 2'] }).expect(200);
    const list = await cred.get('/badge-labels/stations').expect(200);
    expect(list.body.items.find((item: { id: string }) => item.id === s)).toMatchObject({ name: 'Portão P', printers: ['Impressora 1', 'Impressora 2'] });
    const { ticket } = await createTicket(ctx, { digital: true });
    const created = (await job(cred, ticket.id, { stationId: s, printerName: 'Impressora 2' }).expect(201)).body;
    expect(created.requestedPrinter).toBe('Impressora 2');
    const claimed = await pc.post(`/badge-labels/print-jobs/${created.id}/claim`).send({ stationId: s }).expect(200);
    expect(claimed.body.job.requestedPrinter).toBe('Impressora 2');
    const any = (await job(cred, ticket.id, { stationId: null, printerName: 'Impressora 1' }).expect(201)).body;
    expect(any.requestedPrinter).toBeNull();
    await ctx.prisma.badgeLabelPrintJob.deleteMany({ where: { ticketId: ticket.id } });
  });

  it('view: titular mascarado, ingresso e etiqueta; revogado volta label null; perfis e outro evento', async () => {
    const customer = await createCustomer(ctx, { name: 'Viviane Teste', company: 'Acme' });
    const { ticket } = await createTicket(ctx, { customer, category: vip });
    await seller.get(`/badge-labels/tickets/${ticket.id}/view`).expect(403);
    const res = await cred.get(`/badge-labels/tickets/${ticket.id}/view`).expect(200);
    expect(res.body.customer).toMatchObject({ id: customer.id, name: 'Viviane Teste', company: 'Acme' });
    expect(res.body.customer.documentMasked).not.toBe(customer.document);
    expect(JSON.stringify(res.body)).not.toContain(customer.document);
    expect(res.body.ticket).toMatchObject({ id: ticket.id, status: 'PENDING', category: 'VIP' });
    expect(res.body.label.qrPayload).toMatch(/^CRD1:/);

    const { ticket: revoked } = await createTicket(ctx, { status: 'REVOKED' });
    const rev = await cred.get(`/badge-labels/tickets/${revoked.id}/view`).expect(200);
    expect(rev.body.label).toBeNull();
    expect(rev.body.ticket.status).toBe('REVOKED');
    await cred.get(`/badge-labels/tickets/${randomUUID()}/view`).expect(404);
  });

  it('door-list: ordem por nome, paginação, q (nome, empresa, documento exato, curto 422) e presença', async () => {
    const tag = `Zzlista${randomUUID().slice(0, 6).replace(/\d/g, 'x')}`;
    const mk = (suffix: string, extra: object = {}) => createCustomer(ctx, { name: `${tag} ${suffix}`, ...extra });
    const c1 = await mk('Alfa');
    const c2 = await mk('Beta', { company: 'Empresa Ágil', companySearch: 'empresa agil' });
    const c3 = await mk('Gama');
    const noTicket = await mk('Delta');
    const t1 = (await createTicket(ctx, { customer: c1, category: vip })).ticket;
    await createTicket(ctx, { customer: c2 });
    await createTicket(ctx, { customer: c3 });
    const other = await ctx.prisma.event.create({
      data: { name: 'Outro', slug: `o-${randomUUID()}`, timezone: 'America/Sao_Paulo', days: [new Date('2026-12-01T00:00:00Z')], isDefault: false } as never,
    });
    await createTicket(ctx, { customer: noTicket, event: other });

    await seller.get('/customers/door-list').expect(403);
    const all = await cred.get('/customers/door-list').query({ q: tag, pageSize: 2 }).expect(200);
    expect(all.body.items.map((i: { id: string }) => i.id)).toEqual([c1.id, c2.id]);
    expect(all.body.items[0].tickets[0]).toMatchObject({ id: t1.id, category: 'VIP' });
    expect(all.body.items[0].documentMasked).not.toBe(c1.document);
    const page2 = await cred.get('/customers/door-list').query({ q: tag, pageSize: 2, page: 2 }).expect(200);
    expect(page2.body.items.map((i: { id: string }) => i.id)).toEqual([c3.id]);
    expect(page2.body.total ?? page2.body.pagination?.total).toBe(3);

    expect((await cred.get('/customers/door-list').query({ q: 'empresa agil' }).expect(200)).body.items.map((i: { id: string }) => i.id)).toContain(c2.id);
    expect((await cred.get('/customers/door-list').query({ q: c3.document }).expect(200)).body.items.map((i: { id: string }) => i.id)).toEqual([c3.id]);
    // Com termo: auditada como a busca da porta, sem o termo (o documento nunca vai para a auditoria).
    const lookup = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'ticket.validation.lookup', actorUserId: credId },
      orderBy: { occurredAt: 'desc' },
    });
    expect(lookup.metadata).toMatchObject({ kind: 'document', results: 1, source: 'door-list' });
    expect(JSON.stringify(lookup.metadata)).not.toContain(c3.document);
    await cred.get('/customers/door-list').query({ q: 'a' }).expect(422);

    vi.useFakeTimers({ toFake: ['Date'], now: DAY1 });
    await ctx.prisma.ticketValidation.create({
      data: { ticketId: t1.id, eventId: t1.eventId, eventDay: new Date('2026-11-20T00:00:00Z'), validatedById: credId, outcome: 'APPROVED', method: 'MANUAL_SEARCH', requestId: randomUUID() },
    });
    const fresh = (await login('CREDENTIALER')).client; // sessão nova, criada no "dia 1"
    const present = await fresh.get('/customers/door-list').query({ q: tag, presence: 'PRESENT_TODAY' }).expect(200);
    expect(present.body.items.map((i: { id: string }) => i.id)).toEqual([c1.id]);
    expect(present.body.items[0].tickets[0].validatedAt).not.toBeNull();
    const absent = await fresh.get('/customers/door-list').query({ q: tag, presence: 'NOT_PRESENT_TODAY' }).expect(200);
    expect(absent.body.items.map((i: { id: string }) => i.id)).toEqual([c2.id, c3.id]);
  });

  it('estações: heartbeat, dono atual, listagem só online, DELETE só do dono', async () => {
    const id = randomUUID();
    await seller.put(`/badge-labels/stations/${id}`).send({ name: 'X' }).expect(403);
    await pc.put(`/badge-labels/stations/${id}`).send({ name: '' }).expect(422);
    const hb = await beat(pc, id, 'Portão A').expect(200);
    expect(hb.body.station).toMatchObject({ id, name: 'Portão A', online: true });
    expect(hb.body.pendingJobIds).toEqual([]);
    expect((await cred.get('/badge-labels/stations').expect(200)).body.items.map((s: { id: string }) => s.id)).toContain(id);
    await cred.delete(`/badge-labels/stations/${id}`).expect(404);
    await pc.delete(`/badge-labels/stations/${id}`).expect(204);
    expect((await cred.get('/badge-labels/stations').expect(200)).body.items.map((s: { id: string }) => s.id)).not.toContain(id);
    // outro usuário no mesmo computador assume
    const again = await beat(cred2, id, 'Portão B').expect(200);
    expect(again.body.station.name).toBe('Portão B');
    expect((await ctx.prisma.printStation.findUniqueOrThrow({ where: { id } })).userId).not.toBe(pcId);
  });

  it('POST print-jobs: PRINT_STATION_OFFLINE, REVOGADO, outro evento, idempotência', async () => {
    await offlineAll();
    const { ticket } = await createTicket(ctx, { digital: true });
    const off = await job(cred, ticket.id).expect(409);
    expect(off.body.code).toBe('PRINT_STATION_OFFLINE');
    const stationId = randomUUID();
    await beat(pc, stationId).expect(200);
    const offChosen = await job(cred, ticket.id, { stationId: randomUUID() }).expect(409);
    expect(offChosen.body.code).toBe('PRINT_STATION_OFFLINE');
    const { ticket: revoked } = await createTicket(ctx, { status: 'REVOKED' });
    expect((await job(cred, revoked.id).expect(409)).body.code).toBe('TICKET_INVALID_STATE');
    await job(cred, randomUUID()).expect(404);
    await seller.post('/badge-labels/print-jobs').send({}).expect(403);

    const clientRequestId = randomUUID();
    const first = await job(cred, ticket.id, { clientRequestId }).expect(201);
    expect(first.body).toMatchObject({ status: 'PENDING', ticketId: ticket.id, stationId: null, requestedByName: expect.any(String) });
    const second = await job(cred, ticket.id, { clientRequestId }).expect(201);
    expect(second.body.id).toBe(first.body.id);
    expect(await ctx.prisma.badgeLabelPrintJob.count({ where: { requestedById: credId, clientRequestId } })).toBe(1);

    // consulta: quem pediu e ADMIN; outro 404
    await cred.get(`/badge-labels/print-jobs/${first.body.id}`).expect(200);
    await admin.get(`/badge-labels/print-jobs/${first.body.id}`).expect(200);
    await cred2.get(`/badge-labels/print-jobs/${first.body.id}`).expect(404);
    // o heartbeat anuncia o trabalho pendente
    expect((await beat(pc, stationId).expect(200)).body.pendingJobIds).toContain(first.body.id);
  });

  it('claim: só um pega (concorrente), estação de outro usuário 404, escolhida de outro 409', async () => {
    await offlineAll();
    const a = randomUUID();
    const b = randomUUID();
    await beat(pc, a, 'PC A').expect(200);
    await beat(cred2, b, 'PC B').expect(200);
    const { ticket } = await createTicket(ctx, { digital: true });
    const created = (await job(cred, ticket.id).expect(201)).body;

    await cred.post(`/badge-labels/print-jobs/${created.id}/claim`).send({ stationId: a }).expect(404); // estação de outro usuário
    const [r1, r2] = await Promise.all([
      pc.post(`/badge-labels/print-jobs/${created.id}/claim`).send({ stationId: a }),
      cred2.post(`/badge-labels/print-jobs/${created.id}/claim`).send({ stationId: b }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    const won = r1.status === 200 ? r1 : r2;
    const lost = r1.status === 200 ? r2 : r1;
    expect(lost.body.code).toBe('PRINT_JOB_UNAVAILABLE');
    expect(won.body.job.status).toBe('PRINTING');
    expect(won.body.label.qrPayload).toMatch(/^CRD1:/);

    // trabalho dirigido ao computador A não pode ser pego pelo B
    const directed = (await job(cred, ticket.id, { stationId: a }).expect(201)).body;
    const denied = await cred2.post(`/badge-labels/print-jobs/${directed.id}/claim`).send({ stationId: b }).expect(409);
    expect(denied.body.code).toBe('PRINT_JOB_UNAVAILABLE');
    await pc.post(`/badge-labels/print-jobs/${directed.id}/claim`).send({ stationId: a }).expect(200);
  });

  it('expiração preguiçosa: PENDING velho vira EXPIRED ao ler e ao pegar', async () => {
    await offlineAll();
    const s = randomUUID();
    await beat(pc, s).expect(200);
    const { ticket } = await createTicket(ctx, { digital: true });
    const j1 = (await job(cred, ticket.id).expect(201)).body;
    const j2 = (await job(cred, ticket.id).expect(201)).body;
    const old = new Date(Date.now() - 10 * 60_000);
    await ctx.prisma.badgeLabelPrintJob.updateMany({ where: { id: { in: [j1.id, j2.id] } }, data: { createdAt: old } });
    const claim = await pc.post(`/badge-labels/print-jobs/${j1.id}/claim`).send({ stationId: s }).expect(409);
    expect(claim.body.code).toBe('PRINT_JOB_UNAVAILABLE');
    expect((await cred.get(`/badge-labels/print-jobs/${j1.id}`).expect(200)).body.status).toBe('EXPIRED');
    expect((await cred.get(`/badge-labels/print-jobs/${j2.id}`).expect(200)).body.status).toBe('EXPIRED');
    expect((await beat(pc, s).expect(200)).body.pendingJobIds).not.toContain(j2.id);
  });

  it('result PRINTED registra a impressão e audita; repetido 200, diferente 409; só a estação que pegou', async () => {
    await offlineAll();
    const s = randomUUID();
    await beat(pc, s, 'Portão Z').expect(200);
    const { ticket } = await createTicket(ctx, { digital: true });
    const created = (await job(cred, ticket.id, { kind: 'REPRINT' }).expect(201)).body;
    await pc.post(`/badge-labels/print-jobs/${created.id}/result`).send({ stationId: s, ok: true }).expect(404); // ninguém pegou
    await pc.post(`/badge-labels/print-jobs/${created.id}/claim`).send({ stationId: s }).expect(200);
    await cred2.post(`/badge-labels/print-jobs/${created.id}/result`).send({ stationId: s, ok: true }).expect(404);
    await pc.post(`/badge-labels/print-jobs/${created.id}/result`).send({ stationId: s, ok: false }).expect(422);

    const done = await pc.post(`/badge-labels/print-jobs/${created.id}/result`).send({ stationId: s, ok: true, printerName: 'Impressora 2' }).expect(200);
    expect(done.body).toMatchObject({ status: 'PRINTED', stationName: 'Portão Z', printerName: 'Impressora 2', error: null });
    expect(done.body.finishedAt).not.toBeNull();
    const prints = await ctx.prisma.badgeLabelPrint.findMany({ where: { ticketId: ticket.id } });
    expect(prints).toHaveLength(1);
    expect(prints[0]).toMatchObject({ printedById: credId, kind: 'REPRINT', clientRequestId: created.clientRequestId ?? prints[0]!.clientRequestId });
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'checkin.label_printed', actorUserId: credId, entityId: ticket.id }, orderBy: { occurredAt: 'desc' } });
    expect(audit.metadata).toMatchObject({ jobId: created.id, stationName: 'Portão Z · Impressora 2', kind: 'REPRINT' });
    expect(JSON.stringify(audit.metadata)).not.toContain('CRD1');

    await pc.post(`/badge-labels/print-jobs/${created.id}/result`).send({ stationId: s, ok: true }).expect(200);
    expect(await ctx.prisma.badgeLabelPrint.count({ where: { ticketId: ticket.id } })).toBe(1);
    const conflict = await pc.post(`/badge-labels/print-jobs/${created.id}/result`).send({ stationId: s, ok: false, error: 'x' }).expect(409);
    expect(conflict.body.code).toBe('PRINT_JOB_UNAVAILABLE');
  });

  it('result FAILED guarda o motivo e não registra impressão', async () => {
    await offlineAll();
    const s = randomUUID();
    await beat(pc, s).expect(200);
    const { ticket } = await createTicket(ctx, { digital: true });
    const created = (await job(cred, ticket.id).expect(201)).body;
    await pc.post(`/badge-labels/print-jobs/${created.id}/claim`).send({ stationId: s }).expect(200);
    const res = await pc.post(`/badge-labels/print-jobs/${created.id}/result`).send({ stationId: s, ok: false, error: 'Sem papel' }).expect(200);
    expect(res.body).toMatchObject({ status: 'FAILED', error: 'Sem papel' });
    expect(await ctx.prisma.badgeLabelPrint.count({ where: { ticketId: ticket.id } })).toBe(0);
    await pc.post(`/badge-labels/print-jobs/${created.id}/result`).send({ stationId: s, ok: false, error: 'Sem papel' }).expect(200);
  });

  it('várias impressoras no mesmo computador: mesmo nome = grupo; qualquer uma pega e o trabalho diz qual impressora', async () => {
    await offlineAll();
    const p1 = randomUUID();
    const p2 = randomUUID();
    const other = randomUUID();
    const b1 = await pc.put(`/badge-labels/stations/${p1}`).send({ name: 'Portão G', printer: 'QL-820NWB 1' }).expect(200);
    expect(b1.body.station).toMatchObject({ name: 'Portão G', printer: 'QL-820NWB 1' });
    await pc.put(`/badge-labels/stations/${p2}`).send({ name: 'portão g', printer: 'QL-810W 2' }).expect(200);
    await cred2.put(`/badge-labels/stations/${other}`).send({ name: 'Portão H' }).expect(200);
    const list = (await cred.get('/badge-labels/stations').expect(200)).body.items;
    expect(list.find((st: { id: string }) => st.id === other).printer).toBeNull();

    const { ticket } = await createTicket(ctx, { digital: true });
    // Mandado à impressora 1: a 2 (mesmo computador) recebe no heartbeat e pega; o outro computador não.
    const directed = (await job(cred, ticket.id, { stationId: p1 }).expect(201)).body;
    expect(directed.printerName).toBeNull();
    const hb = await pc.put(`/badge-labels/stations/${p2}`).send({ name: 'portão g', printer: 'QL-810W 2' }).expect(200);
    expect(hb.body.pendingJobIds).toContain(directed.id);
    const hbOther = await cred2.put(`/badge-labels/stations/${other}`).send({ name: 'Portão H' }).expect(200);
    expect(hbOther.body.pendingJobIds).not.toContain(directed.id);
    await cred2.post(`/badge-labels/print-jobs/${directed.id}/claim`).send({ stationId: other }).expect(409);
    const claimed = await pc.post(`/badge-labels/print-jobs/${directed.id}/claim`).send({ stationId: p2 }).expect(200);
    expect(claimed.body.job).toMatchObject({ status: 'PRINTING', stationName: 'portão g', printerName: 'QL-810W 2' });
    const done = await pc.post(`/badge-labels/print-jobs/${directed.id}/result`).send({ stationId: p2, ok: true }).expect(200);
    expect(done.body).toMatchObject({ status: 'PRINTED', printerName: 'QL-810W 2' });
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'checkin.label_printed', actorUserId: credId, entityId: ticket.id },
      orderBy: { occurredAt: 'desc' },
    });
    expect(audit.metadata).toMatchObject({ stationName: 'portão g · QL-810W 2' });

    // Impressora 1 desligada: o grupo ainda tem a 2 online, então o pedido para a 1 é aceito.
    await pc.delete(`/badge-labels/stations/${p1}`).expect(204);
    await job(cred, ticket.id, { stationId: p1 }).expect(201);
    // Grupo inteiro desligado: PRINT_STATION_OFFLINE.
    await pc.delete(`/badge-labels/stations/${p2}`).expect(204);
    const off = await job(cred, ticket.id, { stationId: p1 }).expect(409);
    expect(off.body.code).toBe('PRINT_STATION_OFFLINE');
  });
});
