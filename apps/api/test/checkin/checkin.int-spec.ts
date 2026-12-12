/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  createTicket,
  loginAs,
  type CreatedUser,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

const DAY1 = new Date('2026-11-20T15:00:00.000Z');
const DAY2 = new Date('2026-11-21T15:00:00.000Z');

describe('check-in por dia, ocorrências, resumo e correções', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let ana: TestClient;
  let bruno: TestClient;
  let anaUser: CreatedUser;
  let brunoUser: CreatedUser;
  let adminUser: CreatedUser;
  let seller: TestClient;

  const manual = (client: TestClient, ticketId: string, requestId: string = randomUUID()) =>
    client.post('/tickets/validate').send({ method: 'MANUAL', ticketId, requestId });
  const qr = (client: TestClient, payload: string) =>
    client.post('/tickets/validate').send({ method: 'QR', payload, requestId: randomUUID() });
  /** Credenciadores novos, com sessão aberta DENTRO do dia simulado (a sessão real expiraria com o relógio adiantado). */
  const loginAt = async (now: Date, name: string): Promise<{ client: TestClient; user: CreatedUser }> => {
    vi.setSystemTime(now);
    const user = await createStaffUser(ctx, 'CREDENTIALER', { name });
    return { client: await loginAs(ctx, { identifier: user.user.email, password: user.password }), user };
  };
  const approved = (ticketId: string) => ctx.prisma.ticketValidation.count({ where: { ticketId, outcome: 'APPROVED' } });

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx, {
      externalQrRequiresConfirmation: false,
      timezone: 'America/Sao_Paulo',
      days: [new Date('2026-11-20T00:00:00.000Z'), new Date('2026-11-21T00:00:00.000Z')],
      expectedAttendance: 3000,
    });
    adminUser = await createStaffUser(ctx, 'ADMIN');
    anaUser = await createStaffUser(ctx, 'CREDENTIALER', { name: 'Ana Credenciadora' });
    brunoUser = await createStaffUser(ctx, 'CREDENTIALER', { name: 'Bruno Credenciador' });
    const sel = await createStaffUser(ctx, 'SELLER');
    admin = await loginAs(ctx, { identifier: adminUser.user.email, password: adminUser.password });
    ana = await loginAs(ctx, { identifier: anaUser.user.email, password: anaUser.password });
    bruno = await loginAs(ctx, { identifier: brunoUser.user.email, password: brunoUser.password });
    seller = await loginAs(ctx, { identifier: sel.user.email, password: sel.password });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('dia 20 e dia 21 são independentes: um APPROVED por ingresso e dia, repetição no mesmo dia é ALREADY_USED', async () => {
    const { ticket } = await createTicket(ctx, { digital: true });
    vi.useFakeTimers({ toFake: ['Date'], now: DAY1 });
    const a1 = await loginAt(DAY1, 'Ana Dia Um');
    const b1 = await loginAt(DAY1, 'Bruno Dia Um');
    const d1 = await manual(a1.client, ticket.id).expect(200);
    expect(d1.body).toMatchObject({ outcome: 'VALID', eventDay: '2026-11-20' });
    const again = await manual(b1.client, ticket.id).expect(200);
    expect(again.body).toMatchObject({ outcome: 'ALREADY_USED', eventDay: '2026-11-20', firstValidatedByName: 'Ana Dia Um' });

    const a2 = await loginAt(DAY2, 'Ana Dia Dois');
    const b2 = await loginAt(DAY2, 'Bruno Dia Dois');
    const d2 = await manual(b2.client, ticket.id).expect(200);
    expect(d2.body).toMatchObject({ outcome: 'VALID', eventDay: '2026-11-21', validatedByName: 'Bruno Dia Dois' });
    expect((await manual(a2.client, ticket.id).expect(200)).body.outcome).toBe('ALREADY_USED');
    vi.useRealTimers();

    expect(await approved(ticket.id)).toBe(2);
    const days = (await ctx.prisma.ticketValidation.findMany({ where: { ticketId: ticket.id, outcome: 'APPROVED' } })).map((v) =>
      v.eventDay.toISOString().slice(0, 10),
    );
    expect(days.sort()).toEqual(['2026-11-20', '2026-11-21']);
    const row = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(row.status).toBe('VALIDATED');
    expect(row.validatedAt?.getTime()).toBe(
      (await ctx.prisma.ticketValidation.findFirstOrThrow({ where: { ticketId: ticket.id, outcome: 'APPROVED' }, orderBy: { createdAt: 'asc' } })).createdAt.getTime(),
    );
    // ocorrência de repetição no dia
    expect(await ctx.prisma.checkinIncident.count({ where: { ticketId: ticket.id, kind: 'ALREADY_USED_TODAY' } })).toBe(2);
  });

  it('corrida: dois credenciadores no mesmo ingresso e dia geram exatamente 1 aprovação', async () => {
    const { ticket } = await createTicket(ctx, { digital: true });
    const results = await Promise.all([manual(ana, ticket.id), manual(bruno, ticket.id), manual(ana, ticket.id), manual(bruno, ticket.id)]);
    const outcomes = results.map((r) => r.body.outcome as string).sort();
    expect(outcomes).toEqual(['ALREADY_USED', 'ALREADY_USED', 'ALREADY_USED', 'VALID']);
    expect(await approved(ticket.id)).toBe(1);
  });

  it('QR do crachá (código Eduzz) e QR nativo; QR inválido grava ocorrência só com o hash', async () => {
    const eduzz = await createTicket(ctx, { externalTicketId: 'EDZ-CRACHA-77', source: 'EDUZZ' });
    expect((await qr(ana, 'EDZ-CRACHA-77').expect(200)).body).toMatchObject({ outcome: 'VALID', method: 'QR_EXTERNAL' });
    expect(await approved(eduzz.ticket.id)).toBe(1);

    const content = 'LIXO-QUE-NAO-EXISTE-999';
    expect((await qr(ana, content).expect(200)).body).toMatchObject({ outcome: 'INVALID', reason: 'UNRECOGNIZED' });
    const incidents = await ctx.prisma.checkinIncident.findMany({ where: { kind: 'INVALID_QR', reportedById: anaUser.user.id } });
    expect(incidents.length).toBeGreaterThanOrEqual(1);
    expect(incidents[0]?.payloadHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(incidents)).not.toContain(content);
  });

  it('idempotência: mesmo requestId não duplica aprovação nem ocorrência', async () => {
    const { ticket } = await createTicket(ctx, { digital: true });
    const requestId = randomUUID();
    const first = await manual(ana, ticket.id, requestId).expect(200);
    const second = await manual(ana, ticket.id, requestId).expect(200);
    expect(first.body.replayed).toBe(false);
    expect(second.body).toMatchObject({ outcome: 'VALID', replayed: true });
    expect(await approved(ticket.id)).toBe(1);
    expect(await ctx.prisma.checkinIncident.count({ where: { ticketId: ticket.id } })).toBe(0);
  });

  it('GET /checkin/summary: presentes distintos hoje, esperados, meus check-ins e últimas leituras', async () => {
    const before = (await ana.get('/checkin/summary').expect(200)).body;
    expect(before.expected).toBe(3000);
    const customer = await createCustomer(ctx, { name: 'Pessoa Dois Ingressos' });
    const t1 = await createTicket(ctx, { customer, externalOrderId: 'PED-DOIS-1' });
    const t2 = await createTicket(ctx, { customer, externalOrderId: 'PED-DOIS-2' });
    await manual(ana, t1.ticket.id).expect(200);
    await manual(ana, t2.ticket.id).expect(200);
    const after = (await ana.get('/checkin/summary').expect(200)).body;
    expect(after.presentToday).toBe(before.presentToday + 1); // duas entradas da mesma pessoa contam uma vez
    expect(after.myCheckinsToday).toBe(before.myCheckinsToday + 2);
    expect(after.recent[0].customer.documentMasked).toMatch(/\*/);
    expect(after.recent.every((r: { validatedBy: { id: string } }) => r.validatedBy.id === anaUser.user.id)).toBe(true);
    expect(after.eventDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('ocorrência "fora da base": credenciador registra, só ADMIN lista', async () => {
    const created = await bruno
      .post('/checkin/incidents')
      .send({ kind: 'NOT_IN_BASE', personName: 'Fulano de Tal', note: 'Disse ter comprado no portão', entryPoint: 'Portão B' })
      .expect(201);
    expect(created.body).toMatchObject({ kind: 'NOT_IN_BASE', personName: 'Fulano de Tal', entryPoint: 'Portão B' });
    await bruno.post('/checkin/incidents').send({ kind: 'NOT_IN_BASE' }).expect(422);
    await bruno.get('/checkin/incidents').expect(403);
    const list = await admin.get('/checkin/incidents').query({ kind: 'NOT_IN_BASE' }).expect(200);
    expect(list.body.items.some((i: { id: string }) => i.id === created.body.id)).toBe(true);
    const all = await admin.get('/checkin/incidents').expect(200);
    expect(new Set(all.body.items.map((i: { kind: string }) => i.kind)).size).toBeGreaterThan(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'checkin.incident_recorded' } })).toBeGreaterThanOrEqual(1);
  });

  it('correção de cadastro: atualiza nome/empresa/cargo, grava ocorrência e auditoria sem dado pessoal', async () => {
    const customer = await createCustomer(ctx, { name: 'Nome Errado' });
    const { ticket } = await createTicket(ctx, { customer });
    await manual(ana, ticket.id).expect(200);
    await ana.post('/checkin/corrections').send({ ticketId: ticket.id }).expect(422);
    const res = await ana
      .post('/checkin/corrections')
      .send({ ticketId: ticket.id, name: 'Nome Correto Silva', company: 'Empresa Teste', jobTitle: 'Diretor', note: 'Crachá errado' })
      .expect(200);
    expect(res.body).toMatchObject({ customerId: customer.id, name: 'Nome Correto Silva', company: 'Empresa Teste', jobTitle: 'Diretor' });
    const row = await ctx.prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(row.nameSearch).toBe('nome correto silva');
    expect(row.companySearch).toBe('empresa teste');
    expect(await ctx.prisma.checkinIncident.count({ where: { id: res.body.incidentId, kind: 'DATA_CORRECTED' } })).toBe(1);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'checkin.data_corrected', entityId: customer.id } });
    expect(JSON.stringify(log.metadata)).not.toContain('Nome Correto');
    await ana.post('/checkin/corrections').send({ ticketId: randomUUID(), name: 'Alguém Qualquer' }).expect(404);
  });

  it('correção num CNPJ com vários ingressos muda só o nome do ingresso corrigido, não o cadastro da empresa', async () => {
    const company = await createCustomer(ctx, { name: 'Empresa Grande Ltda' });
    const { ticket: first } = await createTicket(ctx, { customer: company, externalOrderId: 'CN-1', externalTicketId: 'CN-1' });
    const { ticket: second } = await createTicket(ctx, { customer: company, externalOrderId: 'CN-2', externalTicketId: 'CN-2' });
    await ctx.prisma.ticket.update({ where: { id: second.id }, data: { holderName: 'Pessoa Dois' } });
    await manual(ana, first.id).expect(200);
    const res = await ana.post('/checkin/corrections').send({ ticketId: first.id, name: 'Pessoa Um Corrigida', email: 'um@exemplo.test' }).expect(200);
    expect(res.body.name).toBe('Pessoa Um Corrigida');
    const [a, b, c] = await Promise.all([
      ctx.prisma.ticket.findUniqueOrThrow({ where: { id: first.id } }),
      ctx.prisma.ticket.findUniqueOrThrow({ where: { id: second.id } }),
      ctx.prisma.customer.findUniqueOrThrow({ where: { id: company.id } }),
    ]);
    expect([a.holderName, a.holderNameSearch, a.holderEmail]).toEqual(['Pessoa Um Corrigida', 'pessoa um corrigida', 'um@exemplo.test']);
    expect(b.holderName).toBe('Pessoa Dois');
    expect(c.name).toBe('Empresa Grande Ltda');
    const label = await ana.get(`/badge-labels/tickets/${first.id}`).expect(200);
    expect(label.body.name).toBe('Pessoa Um Corrigida');
  });

  it('editar dados: credenciador e admin trocam nome, tipo e área do ingresso; etiqueta acompanha', async () => {
    const customer = await createCustomer(ctx, { name: 'Pessoa Da Area' });
    const { ticket } = await createTicket(ctx, { customer, externalOrderId: 'AR-1', externalTicketId: 'AR-1' });
    const gold = await ctx.prisma.ticketCategory.create({ data: { eventId: ticket.eventId, name: 'Gold', nameKey: 'gold' } });
    const vip = await ctx.prisma.ticketCategory.create({ data: { eventId: ticket.eventId, name: 'VIP', nameKey: 'vip' } });
    await ctx.prisma.ticket.update({ where: { id: ticket.id }, data: { categoryId: gold.id } });
    await ana.post('/checkin/corrections').send({ ticketId: ticket.id, categoryId: randomUUID() }).expect(404);
    await ana.post('/checkin/corrections').send({ ticketId: ticket.id, area: 'x'.repeat(41) }).expect(422);
    await ana
      .post('/checkin/corrections')
      .send({ ticketId: ticket.id, name: 'Pessoa Nova Silva', categoryId: vip.id, area: '  Imprensa   Local ' })
      .expect(200);
    const label = await ana.get(`/badge-labels/tickets/${ticket.id}`).expect(200);
    expect(label.body).toMatchObject({ name: 'Pessoa Nova Silva', tier: 'VIP', category: 'VIP', area: 'Imprensa Local' });
    const view = await ana.get(`/badge-labels/tickets/${ticket.id}/view`).expect(200);
    expect(view.body.ticket).toMatchObject({ categoryId: vip.id, category: 'VIP', area: 'Imprensa Local' });
    const log = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: 'checkin.data_corrected', entityId: customer.id },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    });
    expect(log.metadata).toMatchObject({
      fields: ['name', 'area', 'category'],
      areaBefore: null,
      areaAfter: 'Imprensa Local',
      categoryBefore: 'Gold',
      categoryAfter: 'VIP',
    });
    await manual(ana, ticket.id).expect(200);
    await admin.post('/checkin/corrections').send({ ticketId: ticket.id, area: '', categoryId: null }).expect(200);
    const row = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect([row.status, row.area, row.categoryId]).toEqual(['VALIDATED', null, null]);
  });

  it('perfis: vendedor não acessa nada do credenciamento; ADMIN valida e vê o histórico completo', async () => {
    await seller.get('/checkin/summary').expect(403);
    await seller.post('/checkin/incidents').send({ kind: 'NOT_IN_BASE', personName: 'Teste Perfil' }).expect(403);
    await seller.post('/checkin/corrections').send({ ticketId: randomUUID(), name: 'Teste Perfil' }).expect(403);
    await seller.post('/tickets/validate').send({ method: 'MANUAL', ticketId: randomUUID(), requestId: randomUUID() }).expect(403);
    await ana.get('/checkin/incidents').expect(403);
    const { ticket } = await createTicket(ctx, { digital: true });
    await manual(admin, ticket.id).expect(200);
    const all = await admin.get('/validations').query({ pageSize: 100 }).expect(200);
    expect(new Set(all.body.items.map((i: { validatedBy: { id: string } }) => i.validatedBy.id)).size).toBeGreaterThan(1);
    const byDay = await admin.get('/validations').query({ eventDay: '1999-01-01' }).expect(200);
    expect(byDay.body.total).toBe(0);
  });

  it('busca da porta: "presente hoje" depende só da aprovação do dia', async () => {
    const customer = await createCustomer(ctx, { name: 'Busca Por Dia Zeta' });
    const { ticket } = await createTicket(ctx, { customer });
    vi.useFakeTimers({ toFake: ['Date'], now: DAY1 });
    const a1 = await loginAt(DAY1, 'Ana Busca Um');
    await manual(a1.client, ticket.id).expect(200);
    const d1 = await a1.client.get('/customers/search').query({ q: 'busca por dia zeta' }).expect(200);
    expect(d1.body.items[0].tickets[0]).toMatchObject({ status: 'VALIDATED', validatedByName: 'Ana Busca Um' });
    const a2 = await loginAt(DAY2, 'Ana Busca Dois');
    const d2 = await a2.client.get('/customers/search').query({ q: 'busca por dia zeta' }).expect(200);
    expect(d2.body.items[0].tickets[0]).toMatchObject({ status: 'PENDING', validatedAt: null, validatedByName: null });
  });
});
