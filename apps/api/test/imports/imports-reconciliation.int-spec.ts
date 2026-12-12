/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCpf } from '../../src/cli/document-generator.js';
import { createCustomer, createStaffUser, createTestApp, createTicket, loginAs, type TestApp, type TestClient } from '../helpers/index.js';
import { allRows, csv, HEADER, line, mapSuggested, newEvent, upload, waitDone } from './helpers.js';

/** Reimportações: chave de reconciliação (§8.2), situação ausente (§8.3), transferência e credencial (§8.1). */
describe('importação: reimportação e reconciliação', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let adminId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    adminId = a.user.id;
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  /** Envia, mapeia e (por padrão) confirma; devolve a importação concluída. `withStatus=false` omite a coluna de situação. */
  async function run(eventId: string, lines: string[][], options: Record<string, unknown> = {}, withStatus = true, confirm = true) {
    const header = withStatus ? HEADER : HEADER.slice(0, -1);
    const body = withStatus ? lines : lines.map((l) => l.slice(0, -1));
    const up = await upload(admin, csv([header, ...body]), 'lista.csv', eventId);
    expect(up.status).toBe(201);
    const mapped = await mapSuggested(admin, up.body, options);
    expect(mapped.status).toBe(200);
    if (!confirm) return mapped.body;
    expect((await admin.post(`/imports/${mapped.body.id}/confirm`)).status).toBe(202);
    const done = await waitDone(admin, mapped.body.id);
    return { ...done, analysis: mapped.body.analysis, id: mapped.body.id };
  }

  const ticketsOf = (eventId: string, document: string) =>
    ctx.prisma.ticket.findMany({ where: { eventId, customer: { document } }, orderBy: { id: 'asc' } });

  it('§8.2.1: linha com código adota o ingresso do cliente que veio sem código (com o mesmo pedido ou sem pedido)', async () => {
    const event = await newEvent(ctx);
    const [cpfA, cpfB] = [generateCpf(), generateCpf()];
    await run(event.id, [line(cpfA, { name: 'Ana' }), line(cpfB, { name: 'Bia', order: 'P1' })]);
    const second = await run(event.id, [line(cpfA, { name: 'Ana', ticket: 'T-A', order: 'P9' }), line(cpfB, { name: 'Bia', ticket: 'T-B', order: 'P1' })]);
    expect(second.analysis).toMatchObject({ newTickets: 0, updates: 2 });
    expect(second.result.createdTickets).toBe(0);
    for (const [cpf, code] of [[cpfA, 'T-A'], [cpfB, 'T-B']] as const) {
      const tickets = await ticketsOf(event.id, cpf);
      expect(tickets).toHaveLength(1);
      expect(tickets[0]?.externalTicketId).toBe(code);
    }
  });

  it('§8.2.2/3: sem código casa por pedido ou com qualquer ingresso do cliente; nada duplica', async () => {
    const event = await newEvent(ctx);
    const [cpfA, cpfB] = [generateCpf(), generateCpf()];
    await run(event.id, [line(cpfA, { ticket: 'X1', order: 'P1' }), line(cpfB, { order: 'P2' })]);
    // A: sem código, com o mesmo pedido de um ingresso que já tem código. B: sem pedido nem código.
    const again = await run(event.id, [line(cpfA, { order: 'P1' }), line(cpfB)]);
    expect(again.analysis).toMatchObject({ newTickets: 0, unchanged: 2 });
    expect(await ticketsOf(event.id, cpfA)).toHaveLength(1);
    expect(await ticketsOf(event.id, cpfB)).toHaveLength(1);
    // Pedido diferente e sem código é um ingresso novo, com aviso de ingresso adicional.
    const extra = await run(event.id, [line(cpfA, { order: 'P7' })], {}, true, false);
    expect(extra.analysis).toMatchObject({ newTickets: 1 });
    const rows = await allRows(admin, extra.id);
    expect(rows[0].issues.map((i: any) => i.code)).toContain('ADDITIONAL_TICKET');
  });

  it('§8.3: sem coluna de situação a reimportação não reativa ingresso revogado por importação', async () => {
    const event = await newEvent(ctx);
    const cpf = generateCpf();
    await run(event.id, [line(cpf, { ticket: 'R1' })]);
    await run(event.id, [line(cpf, { ticket: 'R1', status: 'Reembolsado' })]);
    expect((await ticketsOf(event.id, cpf))[0]?.status).toBe('REVOKED');
    const again = await run(event.id, [line(cpf, { ticket: 'R1', name: 'Fulano' })], {}, false);
    expect(again.analysis).toMatchObject({ restorations: 0, newTickets: 0 });
    expect((await ticketsOf(event.id, cpf))[0]?.status).toBe('REVOKED');
    // Com a coluna (Pago), a importação reativa o que ela mesma revogou.
    await run(event.id, [line(cpf, { ticket: 'R1', status: 'Pago' })]);
    expect((await ticketsOf(event.id, cpf))[0]?.status).toBe('PENDING');
  });

  it('bloqueio manual nunca é desfeito pela planilha (REVOKED_MANUALLY)', async () => {
    const event = await newEvent(ctx);
    const { ticket, customer } = await createTicket(ctx, { event, externalTicketId: 'M1' });
    await ctx.prisma.ticket.update({ where: { id: ticket.id }, data: { status: 'REVOKED', revokedAt: new Date(), revokedById: adminId, revokedReason: 'Fraude' } });
    const imp = await run(event.id, [line(customer.document, { ticket: 'M1', status: 'Pago' })]);
    const rows = await allRows(admin, imp.id);
    expect(rows[0].issues.map((i: any) => i.code)).toContain('REVOKED_MANUALLY');
    expect((await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe('REVOKED');
  });

  it('transferência: ligada troca o titular e a credencial; desligada (ou ingresso validado) é conflito', async () => {
    const event = await newEvent(ctx);
    const old = await createTicket(ctx, { event, externalTicketId: 'TR1', digital: true });
    const validated = await createTicket(ctx, { event, externalTicketId: 'TR2', status: 'VALIDATED' });
    const newDoc = generateCpf();
    const newDoc2 = generateCpf();

    const off = await run(event.id, [line(newDoc, { ticket: 'TR1' })], { allowHolderChange: true, updateExisting: false }, true, false);
    expect(off.analysis).toMatchObject({ invalid: 1, holderChanges: 0 });
    expect((await allRows(admin, off.id))[0].issues.map((i: any) => i.code)).toContain('EXTERNAL_TICKET_CONFLICT');

    const noPermission = await run(event.id, [line(newDoc, { ticket: 'TR1' })], {}, true, false);
    expect(noPermission.analysis).toMatchObject({ invalid: 1 });

    const blocked = await run(event.id, [line(newDoc2, { ticket: 'TR2' })], { allowHolderChange: true }, true, false);
    expect(blocked.analysis).toMatchObject({ invalid: 1 });
    expect(validated.ticket.id).toBeTruthy();

    const on = await run(event.id, [line(newDoc, { ticket: 'TR1' })], { allowHolderChange: true });
    expect(on.analysis).toMatchObject({ holderChanges: 1, updates: 1 });
    expect(on.result).toMatchObject({ transferredTickets: 1 });
    const after = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: old.ticket.id }, include: { customer: true } });
    expect(after.customer.document).toBe(newDoc);
    expect(after.tokenHash).not.toBeNull();
    expect(after.tokenHash).not.toBe(old.ticket.tokenHash);
    expect(after.shortCodeHash).not.toBe(old.ticket.shortCodeHash);
    expect(after.tokenVersion).toBeGreaterThan(old.ticket.tokenVersion);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'ticket.transferred', entityId: old.ticket.id } })).toBe(1);
  });

  it('§8.1: todo ingresso criado nasce com credencial, mesmo sem conta', async () => {
    const event = await newEvent(ctx);
    const known = await createCustomer(ctx);
    await run(event.id, [line(generateCpf()), line(known.document, { ticket: 'C1' }), line(generateCpf(), { status: 'Cancelado' })]);
    const tickets = await ctx.prisma.ticket.findMany({ where: { eventId: event.id, status: 'PENDING' } });
    expect(tickets).toHaveLength(2);
    for (const ticket of tickets) {
      expect(ticket.tokenHash).not.toBeNull();
      expect(ticket.shortCodeHash).not.toBeNull();
      expect(ticket.digitalIssuedAt).not.toBeNull();
    }
  });

  it('confirmar enquanto outra importação do evento processa devolve 409 explicativo', async () => {
    const event = await newEvent(ctx);
    const first = await run(event.id, [line(generateCpf())], {}, true, false);
    const second = await run(event.id, [line(generateCpf())], {}, true, false);
    await ctx.prisma.import.update({ where: { id: first.id }, data: { status: 'PROCESSING', startedAt: new Date(), heartbeatAt: new Date(), rowsToProcess: 1 } });
    const response = await admin.post(`/imports/${second.id}/confirm`);
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('IMPORT_INVALID_STATE');
    expect(response.body.message).toContain('em processamento');
    await ctx.prisma.import.update({ where: { id: first.id }, data: { status: 'CANCELED', finishedAt: new Date() } });
  });
});
