/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCnpj } from '../../src/cli/document-generator.js';
import { createEvent, createStaffUser, createTestApp, loginAs, type TestApp, type TestClient } from '../helpers/index.js';
import { csv, HEADER, line, mapSuggested, upload, waitDone } from './helpers.js';

describe('importação: nome de cada ingresso quando o mesmo CPF/CNPJ tem vários participantes', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let cred: TestClient;

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx, { isDefault: true });
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    cred = await loginAs(ctx, { identifier: c.user.email, password: c.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  async function importLines(lines: string[][]) {
    const up = await upload(admin, csv([HEADER, ...lines]), 'base.csv');
    expect(up.status).toBe(201);
    const mapped = await mapSuggested(admin, up.body);
    expect(mapped.status).toBe(200);
    await admin.post(`/imports/${mapped.body.id}/confirm`).expect(202);
    const done = await waitDone(admin, mapped.body.id);
    expect(done.status).toBe('COMPLETED');
    return done;
  }

  it('cada ingresso guarda o nome da sua linha; etiqueta, ingresso da porta e busca usam esse nome', async () => {
    const cnpj = generateCnpj();
    await importLines([
      line(cnpj, { name: 'Empresa Exemplo Ltda', email: 'compras@exemplo.test', ticket: 'H1' }),
      line(cnpj, { name: 'Bruna Carvalho', email: 'bruna@exemplo.test', ticket: 'H2' }),
      line(cnpj, { name: 'Diego Ramos', ticket: 'H3' }),
    ]);
    const tickets = await ctx.prisma.ticket.findMany({ where: { externalTicketId: { in: ['H1', 'H2', 'H3'] } }, orderBy: { externalTicketId: 'asc' } });
    expect(tickets.map((t) => [t.holderName, t.holderEmail, t.holderNameSearch])).toEqual([
      ['Empresa Exemplo Ltda', 'compras@exemplo.test', 'empresa exemplo ltda'],
      ['Bruna Carvalho', 'bruna@exemplo.test', 'bruna carvalho'],
      ['Diego Ramos', null, 'diego ramos'],
    ]);
    expect(new Set(tickets.map((t) => t.customerId)).size).toBe(1);

    const label = await cred.get(`/badge-labels/tickets/${tickets[1]!.id}`).expect(200);
    expect(label.body.name).toBe('Bruna Carvalho');
    const view = await cred.get(`/badge-labels/tickets/${tickets[2]!.id}/view`).expect(200);
    expect(view.body.customer.name).toBe('Diego Ramos');
    expect(view.body.ticket.holderName).toBe('Diego Ramos');

    const search = await cred.get('/customers/search').query({ q: 'Bruna Carvalho' }).expect(200);
    expect(search.body.items).toHaveLength(1);
    expect(search.body.items[0].tickets.map((t: any) => t.holderName).sort()).toEqual(['Bruna Carvalho', 'Diego Ramos', 'Empresa Exemplo Ltda']);
  });

  it('reimportar a mesma base preenche o nome dos ingressos que vieram sem ele', async () => {
    const cnpj = generateCnpj();
    await importLines([line(cnpj, { name: 'Outra Empresa SA', ticket: 'R1' }), line(cnpj, { name: 'Paula Lima', ticket: 'R2' })]);
    await ctx.prisma.ticket.updateMany({ where: { externalTicketId: { in: ['R1', 'R2'] } }, data: { holderName: null, holderNameSearch: null } });
    const done = await importLines([line(cnpj, { name: 'Outra Empresa SA', ticket: 'R1' }), line(cnpj, { name: 'Paula Lima', ticket: 'R2' })]);
    expect(done.result).toMatchObject({ createdTickets: 0, updatedTickets: 2 });
    const tickets = await ctx.prisma.ticket.findMany({ where: { externalTicketId: { in: ['R1', 'R2'] } }, orderBy: { externalTicketId: 'asc' } });
    expect(tickets.map((t) => t.holderName)).toEqual(['Outra Empresa SA', 'Paula Lima']);
    const again = await importLines([line(cnpj, { name: 'Outra Empresa SA', ticket: 'R1' }), line(cnpj, { name: 'Paula Lima', ticket: 'R2' })]);
    expect(again.result).toMatchObject({ createdTickets: 0, updatedTickets: 0 });
  });
});
