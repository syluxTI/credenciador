/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCpf } from '../../src/cli/document-generator.js';
import { createCustomer, createStaffUser, createTestApp, createTicket, loginAs, type TestApp, type TestClient } from '../helpers/index.js';
import { allRows, csv, newEvent, upload, waitDone } from './helpers.js';

const HEADER = ['Nome', 'CPF', 'E-mail', 'Telefone', 'Empresa', 'Cargo', 'Faturamento', 'Colaboradores'];
const MAPPING = { name: 0, document: 1, email: 2, phone: 3, company: 4, jobTitle: 5, revenueRange: 6, employeeCount: 7 };

describe('importação ENRICH (Typeform)', () => {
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

  async function run(eventId: string, lines: string[][], options: Record<string, unknown> = {}) {
    const up = await upload(admin, csv([HEADER, ...lines]), 'typeform.csv', eventId);
    expect(up.status).toBe(201);
    const mapped = await admin.put(`/imports/${up.body.id}/mapping`).send({ mapping: MAPPING, options: { mode: 'ENRICH', ...options } });
    expect(mapped.status).toBe(200);
    return mapped.body;
  }

  it('cruza por CPF, e-mail e nome; completa campos; nome marca revisão; sem correspondência vai ao relatório; reimportar não muda', async () => {
    const event = await newEvent(ctx);
    const byCpf = await createCustomer(ctx, { name: 'Ana Souza', nameSearch: 'ana souza', email: 'ana@exemplo.test' });
    const byEmail = await createCustomer(ctx, { name: 'Bruno Lima', nameSearch: 'bruno lima', email: 'bruno@exemplo.test' });
    const byName = await createCustomer(ctx, { name: 'Carla Dias Prado', nameSearch: 'carla dias prado', email: 'carla.antiga@exemplo.test' });
    for (const c of [byCpf, byEmail, byName]) await createTicket(ctx, { event, customer: c });

    const lines = [
      ['Ana Souza', byCpf.document, '', '11999990001', 'Empresa A', 'Diretora', 'Faixa 1', '10 a 50'],
      ['Bruno', '', 'BRUNO@exemplo.test', '', 'Empresa B', 'Gerente', 'Faixa 2', '1 a 10'],
      ['Carla Dias Prado', '', 'outro@exemplo.test', '', 'Empresa C', 'Sócia', 'Faixa 3', '50 a 100'],
      ['Zé Ninguém Silva', generateCpf(), 'ze@exemplo.test', 'abc', 'Empresa D', '', '', ''],
      ['Ana Souza', byCpf.document, '', '', 'Empresa A', 'Diretora', 'Faixa 1', '10 a 50'],
    ];
    const imp = await run(event.id, lines);
    expect(imp.analysis).toMatchObject({ matchedByDocument: 1, matchedByEmail: 1, matchedByName: 1, notMatched: 1, duplicatesInFile: 1, updates: 3 });
    const rows = await allRows(admin, imp.id);
    const codes = rows.flatMap((r: any) => r.issues.map((i: any) => i.code));
    expect(codes).toEqual(expect.arrayContaining(['MATCHED_BY_EMAIL', 'MATCHED_BY_NAME', 'NOT_MATCHED', 'PHONE_INVALID', 'DUPLICATE_IN_FILE']));

    expect((await admin.post(`/imports/${imp.id}/confirm`)).status).toBe(202);
    const done = await waitDone(admin, imp.id);
    expect(done.status).toBe('COMPLETED');
    expect(done.result.enrichedCustomers).toBe(3);

    const a = await ctx.prisma.customer.findUniqueOrThrow({ where: { id: byCpf.id } });
    expect(a).toMatchObject({ company: 'Empresa A', jobTitle: 'Diretora', revenueRange: 'Faixa 1', employeeCount: '10 a 50', phone: '11999990001', phoneOriginal: '11999990001', needsReview: false });
    expect(a.enrichedAt).not.toBeNull();
    const c = await ctx.prisma.customer.findUniqueOrThrow({ where: { id: byName.id } });
    expect(c).toMatchObject({ company: 'Empresa C', needsReview: true });
    expect(await ctx.prisma.customer.count({ where: { name: 'Zé Ninguém Silva' } })).toBe(0);

    const again = await run(event.id, lines);
    expect(again.analysis).toMatchObject({ updates: 0, unchanged: 3, notMatched: 1 });
  });

  it('createMissing cria participante e ingresso, uma vez só', async () => {
    const event = await newEvent(ctx);
    const cpf = generateCpf();
    const lines = [['Dora Nova Silva', cpf, 'dora@exemplo.test', '', 'Empresa E', '', '', '']];
    const imp = await run(event.id, lines, { createMissing: true, defaultCategory: 'Silver' });
    expect(imp.analysis).toMatchObject({ newCustomers: 1, newTickets: 1 });
    await admin.post(`/imports/${imp.id}/confirm`).expect(202);
    expect((await waitDone(admin, imp.id)).status).toBe('COMPLETED');
    const customer = await ctx.prisma.customer.findUniqueOrThrow({ where: { document: cpf }, include: { tickets: true } });
    expect(customer.tickets).toHaveLength(1);
    expect(customer.tickets[0]?.source).toBe('TYPEFORM');

    const again = await run(event.id, lines, { createMissing: true, defaultCategory: 'Silver' });
    expect(again.analysis).toMatchObject({ newCustomers: 0, notMatched: 0 });
  });

  it('exige ao menos CPF, e-mail ou nome mapeado', async () => {
    const event = await newEvent(ctx);
    const up = await upload(admin, csv([HEADER, ['Ana Souza', '', '', '', '', '', '', '']]), 'typeform.csv', event.id);
    await admin.put(`/imports/${up.body.id}/mapping`).send({ mapping: { company: 4 }, options: { mode: 'ENRICH' } }).expect(422);
  });
});
