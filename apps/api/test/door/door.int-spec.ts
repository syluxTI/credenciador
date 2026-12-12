/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- o corpo das respostas do supertest é `any` */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDocument } from '@credenciador/shared';
import { generateCnpj, generateCpf } from '../../src/cli/document-generator.js';
import {
  anonymous,
  createCategory,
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

interface Row {
  validatedBy: { id: string; name: string };
  outcome: string;
}

describe('porta: motor de validação, busca, histórico e painel', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let ana: TestClient;
  let bruno: TestClient;
  let anaUser: CreatedUser;
  let customerClient: TestClient;

  const qr = (client: TestClient, payload: string, extra: Record<string, unknown> = {}) =>
    client.post('/tickets/validate').send({ method: 'QR', payload, requestId: randomUUID(), ...extra });
  const code = (client: TestClient, value: string) =>
    client.post('/tickets/validate').send({ method: 'CODE', code: value, requestId: randomUUID() });
  const manual = (client: TestClient, ticketId: string, requestId: string = randomUUID()) =>
    client.post('/tickets/validate').send({ method: 'MANUAL', ticketId, requestId });
  const count = (where: Record<string, unknown>) => ctx.prisma.ticketValidation.count({ where });

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx, { externalQrRequiresConfirmation: true });
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    anaUser = await createStaffUser(ctx, 'CREDENTIALER', { name: 'Ana Credenciadora' });
    ana = await loginAs(ctx, { identifier: anaUser.user.email, password: anaUser.password });
    const b = await createStaffUser(ctx, 'CREDENTIALER', { name: 'Bruno Credenciador' });
    bruno = await loginAs(ctx, { identifier: b.user.email, password: b.password });
    const sel = await createStaffUser(ctx, 'SELLER');
    customerClient = await loginAs(ctx, { identifier: sel.user.email, password: sel.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('VALID por QR nativo; segunda leitura é ALREADY_USED com a primeira validação', async () => {
    const { ticket, credential } = await createTicket(ctx, { digital: true });
    const first = await qr(ana, credential!.qrPayload).expect(200);
    expect(first.body).toMatchObject({ outcome: 'VALID', method: 'QR_NATIVE', replayed: false, validatedByName: 'Ana Credenciadora' });
    expect(first.body.ticket.documentMasked).toMatch(/\*/);
    expect(JSON.stringify(first.body)).not.toContain((await ctx.prisma.customer.findFirstOrThrow({ where: { tickets: { some: { id: ticket.id } } } })).document);

    const again = await qr(bruno, credential!.qrPayload).expect(200);
    expect(again.body).toMatchObject({ outcome: 'ALREADY_USED', firstValidatedByName: 'Ana Credenciadora', firstValidationMethod: 'QR_NATIVE', validatedByYou: false });
    const mine = await qr(ana, credential!.qrPayload).expect(200);
    expect(mine.body.validatedByYou).toBe(true);
    expect(await count({ ticketId: ticket.id, outcome: 'APPROVED' })).toBe(1);
    expect(await count({ ticketId: ticket.id, outcome: 'DUPLICATE' })).toBe(2);
  });

  it('INVALID: não encontrado, malformado, outro evento, sem autorização, não reconhecido', async () => {
    const { credential } = await createTicket(ctx, { digital: true });
    const forged = `CRD1:${'A'.repeat(32)}`;
    expect((await qr(ana, forged).expect(200)).body).toMatchObject({ outcome: 'INVALID', reason: 'NOT_FOUND', ticket: null });
    expect((await qr(ana, 'CRD1:CURTO').expect(200)).body).toMatchObject({ outcome: 'INVALID', reason: 'MALFORMED' });
    expect((await qr(ana, 'QUALQUER-COISA-123').expect(200)).body).toMatchObject({ outcome: 'INVALID', reason: 'UNRECOGNIZED' });
    expect((await code(ana, 'ZZZZZ-ZZZZZ').expect(200)).body.reason).toBe('NOT_FOUND');

    const other = await createEvent(ctx, { isDefault: false });
    const foreign = await createTicket(ctx, { event: other, digital: true });
    expect((await qr(ana, foreign.credential!.qrPayload).expect(200)).body).toMatchObject({ outcome: 'INVALID', reason: 'WRONG_EVENT' });
    expect((await manual(ana, foreign.ticket.id).expect(200)).body.reason).toBe('WRONG_EVENT');

    const revoked = await createTicket(ctx, { status: 'REVOKED', digital: true });
    const res = await manual(ana, revoked.ticket.id).expect(200);
    expect(res.body).toMatchObject({ outcome: 'INVALID', reason: 'NOT_AUTHORIZED' });
    expect(res.body.ticket.status).toBe('REVOKED');
    expect(await count({ ticketId: revoked.ticket.id, outcome: 'REVOKED' })).toBe(1);
    // nada foi gravado para o conteúdo lido em leituras sem ingresso
    const logs = await ctx.prisma.auditLog.findMany({ where: { action: 'ticket.validation.invalid' } });
    expect(logs.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(logs)).not.toContain(credential!.qrPayload);
    expect(JSON.stringify(logs)).not.toContain('QUALQUER-COISA');
  });

  it('QR externo: NEEDS_CONFIRMATION sem alterar nada; confirm=true valida', async () => {
    const { ticket } = await createTicket(ctx, { externalTicketId: 'EDZ-2605-ABC', source: 'EDUZZ' });
    const need = await qr(ana, '  EDZ-2605-ABC ').expect(200);
    expect(need.body).toMatchObject({ outcome: 'NEEDS_CONFIRMATION', source: 'EXTERNAL_QR' });
    expect((await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe('PENDING');
    expect(await count({ ticketId: ticket.id })).toBe(0);
    // correspondência exata: parte do código não casa
    expect((await qr(ana, 'EDZ-2605').expect(200)).body.reason).toBe('UNRECOGNIZED');
    const ok = await qr(ana, 'EDZ-2605-ABC', { confirm: true }).expect(200);
    expect(ok.body).toMatchObject({ outcome: 'VALID', method: 'QR_EXTERNAL' });
    // já utilizado não pede conferência
    expect((await qr(bruno, 'EDZ-2605-ABC').expect(200)).body.outcome).toBe('ALREADY_USED');
  });

  it('cliente sem primeiro acesso é validado por busca manual e por código (regra 6)', async () => {
    const customer = await createCustomer(ctx, { email: null });
    const a = await createTicket(ctx, { customer, digital: true });
    expect((await manual(ana, a.ticket.id).expect(200)).body.outcome).toBe('VALID');
    const b = await createTicket(ctx, { digital: true });
    const res = await code(bruno, b.credential!.shortCode.toLowerCase().replace('-', ' ')).expect(200);
    expect(res.body).toMatchObject({ outcome: 'VALID', method: 'SHORT_CODE' });
  });

  it('idempotência: mesmo requestId devolve a mesma resposta e grava 1 registro', async () => {
    const { ticket } = await createTicket(ctx);
    const requestId = randomUUID();
    const r1 = await manual(ana, ticket.id, requestId).expect(200);
    const r2 = await manual(ana, ticket.id, requestId).expect(200);
    expect(r1.body.outcome).toBe('VALID');
    expect(r2.body).toMatchObject({ outcome: 'VALID', replayed: true, validatedAt: r1.body.validatedAt });
    expect(await count({ ticketId: ticket.id })).toBe(1);
    // requestId reutilizado para OUTRO ingresso -> 409
    const other = await createTicket(ctx);
    const res = await manual(ana, other.ticket.id, requestId).expect(409);
    expect(res.body.code).toBe('REQUEST_ID_REUSED');
    // duplicata também é idempotente
    const dupId = randomUUID();
    const d1 = await manual(bruno, ticket.id, dupId).expect(200);
    const d2 = await manual(bruno, ticket.id, dupId).expect(200);
    expect(d1.body.outcome).toBe('ALREADY_USED');
    expect(d2.body.outcome).toBe('ALREADY_USED');
    expect(await count({ ticketId: ticket.id, outcome: 'DUPLICATE' })).toBe(1);
  });

  it('requisições idênticas simultâneas (mesmo requestId) respondem igual e gravam 1 registro', async () => {
    const { ticket } = await createTicket(ctx);
    const requestId = randomUUID();
    const results = await Promise.all(Array.from({ length: 6 }, () => manual(ana, ticket.id, requestId)));
    for (const r of results) {
      expect(r.status).toBe(200);
      expect(r.body.outcome).toBe('VALID');
    }
    expect(results.filter((r) => r.body.replayed === false)).toHaveLength(1);
    expect(await count({ ticketId: ticket.id })).toBe(1);
  });

  it('cenário crítico 5: 25 validações simultâneas por 2 credenciadores -> exatamente 1 APPROVED', async () => {
    const { ticket } = await createTicket(ctx, { digital: true });
    const results = await Promise.all(
      Array.from({ length: 25 }, (_, i) => manual(i % 2 === 0 ? ana : bruno, ticket.id)),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(results.filter((r) => r.body.outcome === 'VALID')).toHaveLength(1);
    expect(results.filter((r) => r.body.outcome === 'ALREADY_USED')).toHaveLength(24);
    const winner = results.find((r) => r.body.outcome === 'VALID')!;
    for (const r of results.filter((x) => x.body.outcome === 'ALREADY_USED')) {
      expect(r.body.firstValidatedAt).toBe(winner.body.validatedAt);
      expect(r.body.firstValidatedByName).toBe(winner.body.validatedByName);
    }
    expect(await count({ ticketId: ticket.id, outcome: 'APPROVED' })).toBe(1);
    expect(await count({ ticketId: ticket.id, outcome: 'DUPLICATE' })).toBe(24);
  });

  it('QR e busca manual simultâneos -> exatamente 1 APPROVED', async () => {
    const { ticket, credential } = await createTicket(ctx, { digital: true });
    const results = await Promise.all([
      qr(ana, credential!.qrPayload),
      manual(bruno, ticket.id),
      code(ana, credential!.shortCode),
      qr(bruno, credential!.qrPayload),
    ]);
    expect(results.filter((r) => r.body.outcome === 'VALID')).toHaveLength(1);
    expect(results.filter((r) => r.body.outcome === 'ALREADY_USED')).toHaveLength(3);
    expect(await count({ ticketId: ticket.id, outcome: 'APPROVED' })).toBe(1);
  });

  it('cenário 9: QR adulterado, prefixo trocado e token antigo após reemissão -> INVALID', async () => {
    const { ticket, credential } = await createTicket(ctx, { digital: true });
    const original = credential!.qrPayload;
    const lastIndex = original.length - 1;
    const swapped = original.slice(0, lastIndex) + (original.endsWith('A') ? 'B' : 'A');
    expect((await qr(ana, swapped).expect(200)).body.outcome).toBe('INVALID');
    expect((await qr(ana, original.replace('CRD1:', 'CRD2:')).expect(200)).body.outcome).toBe('INVALID');
    expect((await qr(ana, original.slice(5)).expect(200)).body.outcome).toBe('INVALID');
    await ctx.prisma.$transaction((tx) => ctx.tickets.reissue(tx, ticket.id));
    expect((await qr(ana, original).expect(200)).body).toMatchObject({ outcome: 'INVALID', reason: 'NOT_FOUND' });
    const fresh = ctx.tickets.present(await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } }))!;
    expect((await qr(ana, fresh.qrPayload).expect(200)).body.outcome).toBe('VALID');
    expect(await count({ ticketId: ticket.id, outcome: 'APPROVED' })).toBe(1);
  });

  it('cenário 7: quem não tem o perfil do credenciamento recebe 403 em todas as rotas da porta; anônimo 401', async () => {
    const t = await createTicket(ctx);
    await customerClient.post('/tickets/validate').send({ method: 'MANUAL', ticketId: t.ticket.id, requestId: randomUUID() }).expect(403);
    await customerClient.get('/customers/search?q=teste').expect(403);
    await customerClient.get('/validations').expect(403);
    await anonymous(ctx).get('/validations').expect(401);
    expect((await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: t.ticket.id } })).status).toBe('PENDING');
  });

  it('entrada inválida -> 422; usuário desativado no meio da sessão -> 401', async () => {
    await ana.post('/tickets/validate').send({ method: 'QR', payload: 'x', requestId: 'nao-e-uuid' }).expect(422);
    await ana.post('/tickets/validate').send({ method: 'OUTRO' }).expect(422);
    const u = await createStaffUser(ctx, 'CREDENTIALER');
    const client = await loginAs(ctx, { identifier: u.user.email, password: u.password });
    await client.get('/validations').expect(200);
    await ctx.prisma.user.update({ where: { id: u.user.id }, data: { status: 'DEACTIVATED', deactivatedAt: new Date() } });
    await client.get('/validations').expect(401);
    const t = await createTicket(ctx);
    await manual(client, t.ticket.id).expect(401);
  });

  describe('busca da porta', () => {
    it('nome sem acento, documento completo, CNPJ alfanumérico e códigos de origem', async () => {
      const cat = await createCategory(ctx, await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } }), 'VIP');
      const cpf = generateCpf();
      const joao = await createCustomer(ctx, { name: 'João Müller Çavalcante', document: cpf });
      const t1 = await createTicket(ctx, { customer: joao, category: cat, externalTicketId: 'TKT-998877', externalOrderId: 'PED-5544' });
      const cnpj = generateCnpj({ alphanumeric: true });
      const empresa = await createCustomer(ctx, { name: 'Empresa Zéfiro Ltda', document: cnpj });
      await createTicket(ctx, { customer: empresa });
      await createCustomer(ctx, { name: 'Cliente Sem Ingresso Zéfiro' });

      const byName = await ana.get('/customers/search').query({ q: 'joao muller' }).expect(200);
      expect(byName.body.items).toHaveLength(1);
      const item = byName.body.items[0];
      expect(item).toMatchObject({ name: 'João Müller Çavalcante', documentType: 'CPF' });
      expect(item.documentMasked).toBe(`***.${formatDocument(cpf).slice(4, 11)}-**`);
      expect(item.tickets[0]).toMatchObject({ id: t1.ticket.id, category: 'VIP', status: 'PENDING', validatedByName: null });
      expect(JSON.stringify(byName.body)).not.toContain(cpf);
      expect(JSON.stringify(byName.body)).not.toContain('@');
      // O número do pedido é "dado da compra" do primeiro acesso: o credenciador não o recebe (só o admin).
      expect(item.tickets[0].externalOrderId).toBeNull();
      expect(JSON.stringify((await ana.get('/customers/search').query({ q: formatDocument(cpf) }).expect(200)).body)).not.toContain('PED-5544');
      expect((await admin.get('/customers/search').query({ q: formatDocument(cpf) }).expect(200)).body.items[0].tickets[0].externalOrderId).toBe('PED-5544');

      expect((await ana.get('/customers/search').query({ q: 'zefiro' }).expect(200)).body.items).toHaveLength(1); // só com ingresso
      expect((await ana.get('/customers/search').query({ q: formatDocument(cpf) }).expect(200)).body.items).toHaveLength(1);
      expect((await ana.get('/customers/search').query({ q: formatDocument(cnpj) }).expect(200)).body.items[0].documentType).toBe('CNPJ');
      expect((await ana.get('/customers/search').query({ q: 'TKT-998877' }).expect(200)).body.items[0].id).toBe(joao.id);
      expect((await ana.get('/customers/search').query({ q: 'PED-5544' }).expect(200)).body.items[0].id).toBe(joao.id);
      // prefixo de documento NÃO lista (docs/04 §8.7)
      expect((await ana.get('/customers/search').query({ q: cpf.slice(0, 6) }).expect(200)).body.items).toHaveLength(0);
      expect((await ana.get('/customers/search').query({ q: 'TKT-9988' }).expect(200)).body.items).toHaveLength(0);
      expect((await ana.get('/customers/search').query({ q: 'x' }).expect(422)).body.code).toBe('VALIDATION_ERROR');
    });

    it('mostra quem validou e limita a CUSTOMER_SEARCH_LIMIT com truncated', async () => {
      const c = await createCustomer(ctx, { name: 'Validado Pelo Bruno' });
      const t = await createTicket(ctx, { customer: c });
      await manual(bruno, t.ticket.id).expect(200);
      const res = await ana.get('/customers/search').query({ q: 'validado pelo bruno' }).expect(200);
      expect(res.body.items[0].tickets[0]).toMatchObject({ status: 'VALIDATED', validatedByName: 'Bruno Credenciador' });
      for (let i = 0; i < 22; i += 1) await createTicket(ctx, { customer: await createCustomer(ctx, { name: `Homonimo Lote ${i}` }) });
      const many = await ana.get('/customers/search').query({ q: 'homonimo lote' }).expect(200);
      expect(many.body.items).toHaveLength(20);
      expect(many.body.truncated).toBe(true);
    });
  });

  describe('histórico e painel', () => {
    it('CREDENTIALER só vê as próprias tentativas (ignora validatedById); ADMIN vê todas', async () => {
      const t1 = await createTicket(ctx, { customer: await createCustomer(ctx, { name: 'Histórico Alfa' }) });
      const t2 = await createTicket(ctx, { customer: await createCustomer(ctx, { name: 'Histórico Beta' }) });
      await manual(ana, t1.ticket.id).expect(200);
      await manual(bruno, t2.ticket.id).expect(200);
      const bruno1 = await bruno.get('/validations').query({ validatedById: anaUser.user.id, pageSize: 100 }).expect(200);
      expect(bruno1.body.items.length).toBeGreaterThan(0);
      expect((bruno1.body.items as Row[]).every((i) => i.validatedBy.name === 'Bruno Credenciador')).toBe(true);
      const all = await admin.get('/validations').query({ pageSize: 100 }).expect(200);
      expect(new Set((all.body.items as Row[]).map((i) => i.validatedBy.name)).size).toBeGreaterThan(1);
      const onlyAna = await admin.get('/validations').query({ validatedById: anaUser.user.id, pageSize: 100 }).expect(200);
      expect((onlyAna.body.items as Row[]).every((i) => i.validatedBy.id === anaUser.user.id)).toBe(true);
      const search = await ana.get('/validations').query({ search: 'historico alfa' }).expect(200);
      expect(search.body.items).toHaveLength(1);
      expect(search.body.items[0].customer.documentMasked).toMatch(/\*/);
      expect((await bruno.get('/validations').query({ search: 'historico alfa' }).expect(200)).body.total).toBe(0);
      const dup = await ana.get('/validations').query({ outcome: 'DUPLICATE', pageSize: 2, page: 1 }).expect(200);
      expect((dup.body.items as Row[]).every((i) => i.outcome === 'DUPLICATE')).toBe(true);
      expect(dup.body.pageSize).toBe(2);
    });
  });
});
