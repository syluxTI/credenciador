/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import iconv from 'iconv-lite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { generateCnpj, generateCpf } from '../../src/cli/document-generator.js';
import {
  anonymous,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';
import { csv, HEADER, line, mapSuggested, newEvent, upload, allRows } from './helpers.js';
import { buildXlsx, buildZipBomb, forgeUncompressedSize, type FixtureCell } from './xlsx-fixture.js';

describe('importação: envio e leitura do arquivo', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let credentialer: TestClient;
  let eventId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    credentialer = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    eventId = (await newEvent(ctx)).id;
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('CSV UTF-8 com ";": colunas, perfil, mapeamento sugerido e auditoria; o arquivo não é guardado', async () => {
    const buffer = csv([HEADER, line(generateCpf(), { email: 'a@exemplo.test', status: 'Pago' }), line(generateCpf(), { status: 'Cancelado' }), line(generateCpf(), { status: 'Pago' })]);
    const response = await upload(admin, buffer, 'lista.csv', eventId);
    expect(response.status).toBe(201);
    const imp = response.body;
    expect(imp.status).toBe('UPLOADED');
    expect(imp.fileType).toBe('CSV');
    expect(imp.totalRows).toBe(3);
    expect(imp.suggestedMapping).toMatchObject({ name: 0, document: 1, email: 2, phone: 3, orderId: 4, externalTicketId: 5, category: 6, authorization: 7 });
    const status = imp.columns[7];
    expect(status.suggestedField).toBe('authorization');
    expect(status.distinctValues.find((v: any) => v.value === 'Cancelado').suggestion).toBe('REVOKED');
    expect(status.distinctValues.find((v: any) => v.value === 'Pago').suggestion).toBe('AUTHORIZED');
    const audit = await ctx.prisma.auditLog.findFirst({ where: { action: 'import.uploaded', entityId: imp.id } });
    expect(audit).not.toBeNull();
    // Antes do mapeamento o documento já sai mascarado na prévia.
    const rows = await allRows(admin, imp.id);
    expect(rows[0].raw[1]).toMatch(/^\*\*\*\./);
  });

  it('CSV Windows-1252 com "," preserva os acentos', async () => {
    const cpf = generateCpf();
    const text = [HEADER.join(','), `João Conceição,${cpf},,,,,,Pago`].join('\r\n');
    const response = await upload(admin, iconv.encode(text, 'win1252'), 'excel.csv', eventId);
    expect(response.status).toBe(201);
    const analyzed = await mapSuggested(admin, response.body);
    expect(analyzed.status).toBe(200);
    const rows = await allRows(admin, response.body.id);
    expect(rows[0].data.name).toBe('João Conceição');
  });

  it('XLSX: CPF numérico sem zeros, CNPJ alfanumérico, fórmula só valor, texto com "=" sanitizado e telefone com "+" preservado', async () => {
    const s = (value: string): FixtureCell => ({ kind: 'string', value });
    const cnpj = generateCnpj({ alphanumeric: true });
    // CPF que começa com 0, digitado como número (perde o zero).
    let cpfZero = generateCpf();
    while (!cpfZero.startsWith('0')) cpfZero = generateCpf();
    const buffer = buildXlsx([
      HEADER.map(s),
      [s('Ana'), { kind: 'number', value: Number(cpfZero) }, s(''), s('+5511999990000'), s(''), s(''), s(''), s('Pago')],
      [s('=HYPERLINK("http://x","y")'), s(cnpj), s(''), s(''), s(''), s(''), s(''), s('Pago')],
      [s('Fórmula'), { kind: 'formula', value: 'A1', cached: generateCpf() }, s(''), s(''), s(''), s(''), s(''), s('Pago')],
    ]);
    const response = await upload(admin, buffer, 'planilha.xlsx', eventId);
    expect(response.status).toBe(201);
    expect(response.body.fileType).toBe('XLSX');
    await mapSuggested(admin, response.body);
    const rows = await allRows(admin, response.body.id);
    expect(rows[0].data.documentType).toBe('CPF');
    expect(rows[0].issues.map((i: any) => i.code)).toContain('DOCUMENT_ZERO_PADDED');
    expect(rows[0].data.phone).toBe('11999990000');
    expect(rows[1].data.documentType).toBe('CNPJ');
    expect(rows[1].issues.map((i: any) => i.code)).toContain('VALUE_SANITIZED');
    expect(rows[1].data.name).toBe('HYPERLINK("http://x","y")');
    expect(rows[2].analysis).not.toBe('INVALID'); // valor em cache, fórmula nunca avaliada
  });

  it('recusa .xls, .xlsm, extensões desconhecidas e arquivos disfarçados com orientação', async () => {
    const cases: [string, Buffer][] = [
      ['antigo.xls', Buffer.from('conteudo')],
      ['macros.xlsm', Buffer.from('conteudo')],
      ['texto.txt', Buffer.from('a;b')],
      ['falso.xlsx', Buffer.from('nome;cpf\nA;1')], // CSV com extensão .xlsx
      ['falso-ole.xlsx', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])],
      ['binario.csv', Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])],
      ['docx.xlsx', Buffer.from(zipSync({ 'word/document.xml': strToU8('<x/>'), '[Content_Types].xml': strToU8('<x/>') }))],
      ['planilha.csv', buildXlsx([[{ kind: 'string', value: 'x' }]])], // XLSX com extensão .csv
    ];
    for (const [name, buffer] of cases) {
      const response = await upload(admin, buffer, name, eventId);
      expect(response.status, name).toBe(422);
      expect(response.body.code, name).toBe('IMPORT_FILE_INVALID');
    }
    const xls = await upload(admin, Buffer.from('x'), 'antigo.xls', eventId);
    expect(xls.body.message).toMatch(/\.xlsx ou \.csv/);
  });

  it('recusa zip bomb (inclusive com tamanho forjado) e arquivo acima de 10 MB', async () => {
    const bomb = await upload(admin, buildZipBomb(70), 'bomba.xlsx', eventId);
    expect(bomb.status).toBe(422);
    expect(bomb.body.code).toBe('IMPORT_FILE_INVALID');
    const forged = forgeUncompressedSize(buildZipBomb(70), 'xl/worksheets/sheet1.xml', 1000);
    const forgedResponse = await upload(admin, forged, 'forjado.xlsx', eventId);
    expect(forgedResponse.status).toBe(422);
    const big = await upload(admin, Buffer.alloc(10 * 1024 * 1024 + 10, 0x41), 'grande.csv', eventId);
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('IMPORT_FILE_TOO_LARGE');
  });

  it('só ADMIN: credenciador recebe 403 e anônimo 401', async () => {
    const buffer = csv([HEADER, line(generateCpf())]);
    expect((await upload(credentialer, buffer, 'a.csv', eventId)).status).toBe(403);
    expect((await credentialer.get('/imports')).status).toBe(403);
    expect((await anonymous(ctx).get('/imports')).status).toBe(401);
  });

  it('limita 20 envios por hora por usuário', async () => {
    const a = await createStaffUser(ctx, 'ADMIN');
    const limited = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const buffer = csv([HEADER, line(generateCpf())]);
    let last = 201;
    for (let i = 0; i < 21; i += 1) last = (await upload(limited, buffer, 'a.csv', eventId)).status;
    expect(last).toBe(429);
  });
});
