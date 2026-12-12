/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCnpj, generateCpf } from '../../src/cli/document-generator.js';
import {
  createCategory,
  createCustomer,
  createStaffUser,
  createTestApp,
  createTicket,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';
import { neutralizeCsvCell } from '../../src/modules/imports/imports.service.js';
import { ImportProcessorService } from '../../src/modules/imports/import-processor.service.js';
import { allRows, csv, HEADER, line, mapSuggested, newEvent, upload, waitDone } from './helpers.js';

describe('importação: análise, confirmação e processamento', () => {
  let ctx: TestApp;
  let admin: TestClient;

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  async function prepare(eventId: string, lines: string[][], options: Record<string, unknown> = {}) {
    const up = await upload(admin, csv([HEADER, ...lines]), 'lista.csv', eventId);
    expect(up.status).toBe(201);
    const mapped = await mapSuggested(admin, up.body, options);
    expect(mapped.status).toBe(200);
    return mapped.body;
  }

  it('cenário crítico: CPFs duplicados (primeira vale) e mesmo CPF com ingressos diferentes (2 ingressos); conflito de código', async () => {
    const event = await newEvent(ctx);
    const [cpf1, cpf2, cpf3, bad] = [generateCpf(), generateCpf(), generateCpf(), '123.456.789-00'];
    const imp = await prepare(event.id, [
      line(cpf1, { name: 'Ana', email: 'ana@exemplo.test' }),
      line(cpf1, { name: 'Ana Repetida' }),
      line(cpf2, { ticket: 'T1' }),
      line(cpf2, { ticket: 'T2' }),
      line(cpf2, { ticket: 'T1' }),
      line(cpf3, { ticket: 'T1' }),
      line(bad),
      line(''),
    ]);
    expect(imp.status).toBe('VALIDATED');
    expect(imp.analysis).toMatchObject({ newCustomers: 2, newTickets: 3, duplicatesInFile: 2, invalid: 3, updates: 0, unchanged: 0 });
    const rows = await allRows(admin, imp.id);
    expect(rows.map((r: any) => r.analysis)).toEqual(['NEW', 'DUPLICATE_IN_FILE', 'NEW', 'NEW_TICKET', 'DUPLICATE_IN_FILE', 'INVALID', 'INVALID', 'INVALID']);
    expect(rows[3].issues.map((i: any) => i.code)).toContain('ADDITIONAL_TICKET');
    expect(rows[5].issues.map((i: any) => i.code)).toContain('EXTERNAL_TICKET_CONFLICT');
    expect(rows[6].issues.map((i: any) => i.code)).toContain('DOCUMENT_INVALID');
    expect(rows[7].issues.map((i: any) => i.code)).toContain('DOCUMENT_MISSING');
    // Nada nas tabelas de negócio antes da confirmação; documento sempre mascarado.
    expect(await ctx.prisma.customer.count()).toBe(0);
    expect(JSON.stringify(rows)).not.toContain(cpf1);
    expect(rows[0].data.documentMasked).toMatch(/^\*\*\*\./);

    const confirm = await admin.post(`/imports/${imp.id}/confirm`);
    expect(confirm.status).toBe(202);
    expect((await admin.post(`/imports/${imp.id}/confirm`)).status).toBe(409);
    const done = await waitDone(admin, imp.id);
    expect(done.status).toBe('COMPLETED');
    expect(done.result).toMatchObject({ createdCustomers: 2, createdTickets: 3, skippedRows: 5, failedRows: 0 });
    expect(done.progress).toEqual({ processed: 8, total: 8 });
    expect(await ctx.prisma.ticket.count({ where: { eventId: event.id } })).toBe(3);
    expect((await ctx.prisma.customer.findUnique({ where: { document: cpf1 } }))?.name).toBe('Ana');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'import.completed', entityId: imp.id } })).toBe(1);

    // Reimportação do mesmo arquivo: nada duplica e o aviso de reenvio aparece.
    const again = await prepare(event.id, [
      line(cpf1, { name: 'Ana', email: 'ana@exemplo.test' }),
      line(cpf1, { name: 'Ana Repetida' }),
      line(cpf2, { ticket: 'T1' }),
      line(cpf2, { ticket: 'T2' }),
      line(cpf2, { ticket: 'T1' }),
      line(cpf3, { ticket: 'T1' }),
      line('123.456.789-00'),
      line(''),
    ]);
    expect(again.duplicateOfImportId).toBe(imp.id);
    expect(again.analysis).toMatchObject({ newTickets: 0, unchanged: 3, duplicatesInFile: 2, invalid: 3 });
    await admin.post(`/imports/${again.id}/confirm`);
    await waitDone(admin, again.id);
    expect(await ctx.prisma.ticket.count({ where: { eventId: event.id } })).toBe(3);
    expect(await ctx.prisma.customer.count()).toBe(2);
  });

  it('clientes já cadastrados: NEW_TICKET, UPDATE (só preenche vazios), UNCHANGED e nome diferente mantém o cadastrado', async () => {
    const event = await newEvent(ctx);
    const vip = await createCategory(ctx, event, 'VIP');
    const empty = await createCustomer(ctx, { name: 'Fulano Cadastrado', email: null });
    const full = await createCustomer(ctx, { name: 'Completa Silva', email: 'completa@exemplo.test', phone: '11988887777' });
    await createTicket(ctx, { event, customer: empty, externalTicketId: 'E1' });
    const e3 = await createTicket(ctx, { event, customer: full, externalTicketId: 'E3', category: vip });
    await ctx.prisma.ticket.update({ where: { id: e3.ticket.id }, data: { holderName: 'Completa Silva', holderEmail: 'completa@exemplo.test' } });
    const imp = await prepare(event.id, [
      line(empty.document, { name: 'Outro Nome', email: 'novo@exemplo.test', ticket: 'E1', category: 'VIP' }),
      line(empty.document, { ticket: 'E2' }),
      line(full.document, { name: 'Completa Silva', email: 'completa@exemplo.test', phone: '11988887777', ticket: 'E3', category: 'VIP' }),
    ]);
    expect(imp.analysis).toMatchObject({ updates: 1, newTickets: 1, unchanged: 1, newCustomers: 0 });
    const rows = await allRows(admin, imp.id);
    expect(rows.map((r: any) => r.analysis)).toEqual(['UPDATE', 'NEW_TICKET', 'UNCHANGED']);
    expect(rows[0].issues.map((i: any) => i.code)).toContain('NAME_DIFFERS');
    await admin.post(`/imports/${imp.id}/confirm`);
    const done = await waitDone(admin, imp.id);
    expect(done.result).toMatchObject({ createdTickets: 1, updatedTickets: 1, updatedCustomers: 1, skippedRows: 1 });
    const after = await ctx.prisma.customer.findUniqueOrThrow({ where: { id: empty.id } });
    expect(after.name).toBe('Fulano Cadastrado');
    expect(after.email).toBe('novo@exemplo.test');
  });

  it('revogação: ingresso validado nada muda (aviso); pendente é bloqueado; cliente sem ingresso anterior recebe QR no novo ingresso', async () => {
    const event = await newEvent(ctx);
    const validated = await createTicket(ctx, { event, status: 'VALIDATED', externalTicketId: 'V1' });
    await ctx.prisma.ticket.update({ where: { id: validated.ticket.id }, data: { holderName: 'Fulano de Tal' } });
    const pending = await createTicket(ctx, { event, externalTicketId: 'P1' });
    const withAccount = await createCustomer(ctx);
    const imp = await prepare(event.id, [
      line(validated.customer.document, { ticket: 'V1', status: 'Cancelado' }),
      line(pending.customer.document, { ticket: 'P1', status: 'Reembolsado' }),
      line(withAccount.document, { ticket: 'N1', status: 'Pago' }),
    ]);
    expect(imp.analysis).toMatchObject({ revocations: 1, unchanged: 1, updates: 1, newTickets: 1 });
    const rows = await allRows(admin, imp.id);
    expect(rows[0].issues.map((i: any) => i.code)).toContain('ALREADY_VALIDATED');
    await admin.post(`/imports/${imp.id}/confirm`);
    const done = await waitDone(admin, imp.id);
    expect(done.result).toMatchObject({ revokedTickets: 1, createdTickets: 1 });
    expect((await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: validated.ticket.id } })).status).toBe('VALIDATED');
    const revoked = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: pending.ticket.id } });
    expect(revoked.status).toBe('REVOKED');
    expect(revoked.revokedImportId).toBe(imp.id);
    const created = await ctx.prisma.ticket.findFirstOrThrow({ where: { eventId: event.id, externalTicketId: 'N1' } });
    expect(created.digitalIssuedAt).not.toBeNull();
    expect(created.tokenHash).not.toBeNull();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'ticket.revoked' } })).toBeGreaterThanOrEqual(1);
  });

  it('valor de situação não classificado é erro; categoria padrão; CNPJ; remapear substitui a análise', async () => {
    const event = await newEvent(ctx);
    const up = await upload(admin, csv([HEADER, line(generateCpf(), { status: 'Talvez' }), line(generateCnpj({ alphanumeric: true }), { status: 'Pago', name: '' })]), 'a.csv', event.id);
    const mapping = { ...up.body.suggestedMapping };
    const first = await admin.put(`/imports/${up.body.id}/mapping`).send({ mapping, options: { authorizationValues: { pago: 'AUTHORIZED' }, defaultCategory: 'Geral' } });
    expect(first.body.analysis).toMatchObject({ invalid: 1, newCustomers: 1 });
    const rows = await allRows(admin, up.body.id);
    expect(rows[0].issues.map((i: any) => i.code)).toContain('AUTHORIZATION_UNKNOWN');
    expect(rows[1].issues.map((i: any) => i.code)).toContain('NAME_MISSING');
    expect(rows[1].data.category).toBe('Geral');
    const second = await admin.put(`/imports/${up.body.id}/mapping`).send({ mapping, options: { authorizationValues: { pago: 'AUTHORIZED', talvez: 'REVOKED' } } });
    expect(second.body.analysis).toMatchObject({ invalid: 0, newCustomers: 2 });
    const filtered = await admin.get(`/imports/${up.body.id}/rows?analysis=INVALID`);
    expect(filtered.body.total).toBe(0);
    await admin.post(`/imports/${up.body.id}/confirm`);
    const done = await waitDone(admin, up.body.id);
    expect(done.result).toMatchObject({ createdCustomers: 2, createdTickets: 2 });
    const revoked = await ctx.prisma.ticket.count({ where: { eventId: event.id, status: 'REVOKED' } });
    expect(revoked).toBe(1);
  });

  it('mapeamento inválido, estado inválido e cancelamento', async () => {
    const event = await newEvent(ctx);
    const up = await upload(admin, csv([HEADER, line(generateCpf())]), 'a.csv', event.id);
    const bad = await admin.put(`/imports/${up.body.id}/mapping`).send({ mapping: { document: 40 } });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe('IMPORT_MAPPING_INVALID');
    const dup = await admin.put(`/imports/${up.body.id}/mapping`).send({ mapping: { document: 1, name: 1 } });
    expect(dup.status).toBe(422);
    expect((await admin.post(`/imports/${up.body.id}/confirm`)).status).toBe(409); // ainda UPLOADED
    const canceled = await admin.post(`/imports/${up.body.id}/cancel`);
    expect(canceled.status).toBe(200);
    expect(canceled.body.status).toBe('CANCELED');
    expect((await admin.post(`/imports/${up.body.id}/cancel`)).status).toBe(409);
    expect((await admin.put(`/imports/${up.body.id}/mapping`).send({ mapping: { document: 1 } })).status).toBe(409);
    const list = await admin.get('/imports?status=CANCELED');
    expect(list.body.items.length).toBeGreaterThanOrEqual(1);
    expect((await admin.get('/imports/00000000-0000-7000-8000-000000000000')).status).toBe(404);
  });

  it('report.csv: só linhas com ocorrência, UTF-8 com BOM, ";" e células neutralizadas', async () => {
    const event = await newEvent(ctx);
    const imp = await prepare(event.id, [
      line(generateCpf(), { name: '=SOMA(A1)' }),
      line(generateCpf(), { name: '-cmd|x' }),
      line('000', { name: 'Fulano' }),
      line(generateCpf(), { name: 'Limpa Silva', email: 'ok@exemplo.test', phone: '11999990000', category: 'VIP' }),
    ]);
    const response = await admin.get(`/imports/${imp.id}/report.csv`).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (chunk: Buffer) => parts.push(chunk));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(response.headers['content-type']).toContain('text/csv');
    const raw = response.body as Buffer;
    expect([raw[0], raw[1], raw[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const text = raw.toString('utf8');
    expect(text.split('\r\n')[0]).toContain('Linha;Classificação');
    expect(text).not.toMatch(/;=SOMA|;-cmd/); // saneados na leitura (o prefixo de fórmula é removido)
    expect(neutralizeCsvCell('=1+1')).toBe("'=1+1");
    expect(neutralizeCsvCell('@x')).toBe("'@x");
    expect(neutralizeCsvCell('\tx')).toBe("'\tx");
    expect(neutralizeCsvCell('-5')).toBe("'-5");
    expect(neutralizeCsvCell('Maria')).toBe('Maria');
    expect(text).toContain('DOCUMENT_INVALID');
    expect(text).not.toContain('Limpa Silva');
  });

  it('retoma importação PROCESSING com batimento antigo a partir das linhas sem resultado', async () => {
    const event = await newEvent(ctx);
    const imp = await prepare(event.id, [line(generateCpf()), line(generateCpf()), line(generateCpf())]);
    const old = new Date(Date.now() - 10 * 60_000);
    await ctx.prisma.import.update({ where: { id: imp.id }, data: { status: 'PROCESSING', startedAt: old, heartbeatAt: old, rowsToProcess: 3 } });
    await ctx.app.get(ImportProcessorService).recoverStale();
    const done = await waitDone(admin, imp.id);
    expect(done.status).toBe('COMPLETED');
    expect(done.result.createdTickets).toBe(3);
  });
});
