/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCpf } from '../../src/cli/document-generator.js';
import { createStaffUser, createTestApp, loginAs, type TestApp, type TestClient } from '../helpers/index.js';
import { allRows, mapSuggested, newEvent, upload, waitDone } from './helpers.js';
import { buildXlsx, type FixtureCell } from './xlsx-fixture.js';

type Field = 'code' | 'name' | 'email' | 'doc' | 'phone' | 'category' | 'status' | 'invoice' | 'buyerName' | 'buyerEmail' | 'buyerDoc';
interface Variant {
  label: string;
  headers: Partial<Record<Field, string>>;
  status: { ok: string; bad: string };
  format: 'csv' | 'xlsx';
  expected: Partial<Record<string, string>>;
}

const VARIANTS: Variant[] = [
  {
    label: 'estilo da API (inglês), CSV com BOM e ";"',
    headers: { code: 'inviteKey', name: 'Name', email: 'Email', doc: 'Document', phone: 'Phone', category: 'Ticket', status: 'Status', invoice: 'invoiceId', buyerName: 'Buyer Name', buyerEmail: 'Buyer Email', buyerDoc: 'Buyer Document' },
    status: { ok: 'confirmed', bad: 'locked' },
    format: 'csv',
    expected: { externalTicketId: 'inviteKey', name: 'Name', email: 'Email', document: 'Document', phone: 'Phone', category: 'Ticket', authorization: 'Status', orderId: 'invoiceId' },
  },
  {
    label: 'português com "Nº", XLSX',
    headers: { code: 'Nº do ingresso', name: 'Nome do participante', email: 'E-mail do participante', doc: 'CPF do participante', phone: 'Celular', category: 'Tipo de ingresso', status: 'Situação', invoice: 'Nº da fatura', buyerName: 'Nome do comprador', buyerEmail: 'E-mail do comprador', buyerDoc: 'CPF do comprador' },
    status: { ok: 'Atribuído', bad: 'Cancelado' },
    format: 'xlsx',
    expected: { externalTicketId: 'Nº do ingresso', name: 'Nome do participante', email: 'E-mail do participante', document: 'CPF do participante', phone: 'Celular', category: 'Tipo de ingresso', authorization: 'Situação', orderId: 'Nº da fatura' },
  },
  {
    label: 'português "Ingresso nº" + "Ingresso" (tipo), CSV',
    headers: { code: 'Ingresso nº', name: 'Participante', email: 'Email', doc: 'CPF/CNPJ', phone: 'Telefone do participante', category: 'Ingresso', status: 'Status do ingresso', invoice: 'Fatura', buyerName: 'Nome do comprador', buyerDoc: 'CPF do comprador' },
    status: { ok: 'Atribuído', bad: 'Reembolsado' },
    format: 'csv',
    expected: { externalTicketId: 'Ingresso nº', name: 'Participante', email: 'Email', document: 'CPF/CNPJ', phone: 'Telefone do participante', category: 'Ingresso', authorization: 'Status do ingresso', orderId: 'Fatura' },
  },
  {
    label: '"Código" sozinho + "Ingresso" (tipo), XLSX',
    headers: { code: 'Código', name: 'Nome', email: 'E-mail', doc: 'Documento', phone: 'Telefone', category: 'Ingresso', status: 'Status', invoice: 'Número da fatura', buyerName: 'Nome do comprador', buyerEmail: 'E-mail do comprador', buyerDoc: 'CPF do comprador' },
    status: { ok: 'Atribuído', bad: 'Não atribuído' },
    format: 'xlsx',
    expected: { externalTicketId: 'Código', name: 'Nome', email: 'E-mail', document: 'Documento', phone: 'Telefone', category: 'Ingresso', authorization: 'Status', orderId: 'Número da fatura' },
  },
];

describe('importação: cabeçalhos plausíveis da Eduzz', () => {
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

  it.each(VARIANTS)('$label', async (variant) => {
    const event = await newEvent(ctx);
    let zeroCpf = generateCpf();
    while (!zeroCpf.startsWith('0')) zeroCpf = generateCpf();
    const buyer = generateCpf();
    const tag = String(Math.floor(1000 + Math.random() * 8999));
    // Mesma fatura, comprador diferente do participante; códigos no formato 4 dígitos + 6 letras e numérico com zero à esquerda.
    const people = [
      { code: `${tag}PTVIPJ`, name: 'Ana Participante', doc: zeroCpf, status: variant.status.ok, phone: '+5515999999999' },
      { code: `${tag}QWERTY`, name: 'Bruno Convidado', doc: generateCpf(), status: variant.status.ok, phone: '(11) 99999-1111' },
      { code: `0${tag}12345`, name: 'Carla Cancelada', doc: generateCpf(), status: variant.status.bad, phone: '11988887777' },
    ];
    const fields = (Object.keys(variant.headers) as Field[]);
    const cellValue = (p: (typeof people)[number], i: number, f: Field): string | number => {
      switch (f) {
        case 'code': return p.code;
        case 'name': return p.name;
        case 'email': return `p${tag}${i}@exemplo.test`;
        // Sem máscara e, no XLSX, número puro (o zero à esquerda se perde, como no Excel).
        case 'doc': return variant.format === 'xlsx' ? Number(p.doc) : p.doc.replace(/^0/, '');
        case 'phone': return p.phone;
        case 'category': return 'VIP';
        case 'status': return p.status;
        case 'invoice': return 'F-90001';
        case 'buyerName': return 'Comprador Pagante';
        case 'buyerEmail': return 'comprador@exemplo.test';
        case 'buyerDoc': return buyer;
      }
    };
    let buffer: Buffer;
    let filename: string;
    if (variant.format === 'xlsx') {
      const s = (value: string): FixtureCell => ({ kind: 'string', value });
      const rows: FixtureCell[][] = [
        fields.map((f) => s(variant.headers[f] as string)),
        ...people.map((p, i) => fields.map((f): FixtureCell => {
          const v = cellValue(p, i, f);
          return f === 'doc' ? { kind: 'number', value: v as number } : s(String(v));
        })),
      ];
      buffer = buildXlsx(rows);
      filename = 'eduzz.xlsx';
    } else {
      const lines = [fields.map((f) => variant.headers[f] as string), ...people.map((p, i) => fields.map((f) => String(cellValue(p, i, f))))];
      buffer = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(lines.map((l) => l.join(';')).join('\r\n'), 'utf8')]);
      filename = 'eduzz.csv';
    }

    const up = await upload(admin, buffer, filename, event.id);
    expect(up.status).toBe(201);
    // Mapeamento detectado: cada campo na coluna certa; o comprador não toma o lugar do participante.
    const headerAt = (field: string): string | undefined => up.body.columns[up.body.suggestedMapping[field]]?.header;
    for (const [field, header] of Object.entries(variant.expected)) expect(headerAt(field), field).toBe(header);

    const mapped = await mapSuggested(admin, up.body, { source: 'EDUZZ' });
    expect(mapped.status).toBe(200);
    const rows = await allRows(admin, up.body.id);
    expect(rows[0].issues.map((i: any) => i.code)).toContain('DOCUMENT_ZERO_PADDED');
    expect(rows.every((r: any) => r.analysis !== 'INVALID')).toBe(true);
    expect((await admin.post(`/imports/${up.body.id}/confirm`)).status).toBe(202);
    const done = await waitDone(admin, up.body.id);
    expect(done.status).toBe('COMPLETED');

    const tickets = await ctx.prisma.ticket.findMany({ where: { eventId: event.id }, include: { customer: true }, orderBy: { externalTicketId: 'asc' } });
    expect(tickets).toHaveLength(3);
    for (const t of tickets) {
      expect(t.source).toBe('EDUZZ');
      expect(t.externalOrderId).toBe('F-90001');
    }
    expect(tickets.map((t) => t.externalTicketId).sort()).toEqual(people.map((p) => p.code).sort());
    const byCode = new Map(tickets.map((t) => [t.externalTicketId, t]));
    expect(byCode.get(people[0]!.code)?.customer.document).toBe(zeroCpf); // titular = participante, não o comprador
    expect(byCode.get(people[2]!.code)?.status).toBe('REVOKED');
    expect(byCode.get(people[1]!.code)?.status).toBe('PENDING');
    expect(byCode.get(people[0]!.code)?.customer.phone).toBe('15999999999');
    expect(tickets.some((t) => t.customer.document === buyer)).toBe(false);
  });
});
