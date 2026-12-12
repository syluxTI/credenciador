/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- o corpo das respostas do supertest é `any` */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvent, createStaffUser, createTestApp, createTicket, loginAs, type TestApp, type TestClient } from '../helpers/index.js';

describe('porta: leitura tolerante do QR externo', () => {
  let ctx: TestApp;
  let ana: TestClient;
  const qr = (payload: string, extra: Record<string, unknown> = {}) =>
    ana.post('/tickets/validate').send({ method: 'QR', payload, requestId: randomUUID(), ...extra });

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx, { externalQrRequiresConfirmation: true });
    const u = await createStaffUser(ctx, 'CREDENTIALER');
    ana = await loginAs(ctx, { identifier: u.user.email, password: u.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('URL com o inviteKey de um ingresso importado: pede confirmação e credencia', async () => {
    const { ticket } = await createTicket(ctx, { externalTicketId: '2605PTVIPJ', source: 'EDUZZ' });
    const url = 'https://eventos.exemplo.test/ingresso/2605ptvipj?utm=1';
    const need = (await qr(url).expect(200)).body;
    expect(need).toMatchObject({ outcome: 'NEEDS_CONFIRMATION', source: 'EXTERNAL_QR' });
    expect((await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe('PENDING');
    const ok = (await qr(url, { confirm: true }).expect(200)).body;
    expect(ok).toMatchObject({ outcome: 'VALID', method: 'QR_EXTERNAL' });
    expect((await qr('{"inviteKey":"2605PTVIPJ"}').expect(200)).body.outcome).toBe('ALREADY_USED');
  });

  it('código numérico com zero à esquerda em texto composto', async () => {
    await createTicket(ctx, { externalTicketId: '0430794', source: 'EDUZZ' });
    expect((await qr('BRL2026|0430794').expect(200)).body.outcome).toBe('NEEDS_CONFIRMATION');
    expect((await qr('BRL2026|430794').expect(200)).body.reason).toBe('UNRECOGNIZED'); // sem o zero não casa
  });

  it('código inexistente, token assinado e texto sem código: inválido, sem vazar dados', async () => {
    await createTicket(ctx, { externalTicketId: '1111ABCDEF', source: 'EDUZZ' });
    for (const text of ['https://e.test/ingresso/9999ZZZZZZ', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln', 'sem codigo aqui']) {
      const res = (await qr(text).expect(200)).body;
      expect(res).toMatchObject({ outcome: 'INVALID', reason: 'UNRECOGNIZED' });
      expect(res.ticket ?? null).toBeNull();
    }
  });

  it('código ambíguo (dois ingressos cujos códigos só diferem na caixa): inválido', async () => {
    await createTicket(ctx, { externalTicketId: '7777DUPLIC', source: 'EDUZZ' });
    await createTicket(ctx, { externalTicketId: '7777duplic', source: 'SPREADSHEET' });
    const res = (await qr('https://e.test/c?code=7777duplic').expect(200)).body;
    expect(res).toMatchObject({ outcome: 'INVALID', reason: 'UNRECOGNIZED' });
  });

  it('o conteúdo lido não vai para o log de auditoria', async () => {
    await qr('https://e.test/c?code=SEGREDO0001XYZ').expect(200);
    const logs = await ctx.prisma.auditLog.findMany({ where: { action: 'ticket.validation.invalid' } });
    expect(JSON.stringify(logs)).not.toContain('SEGREDO0001XYZ');
  });
});
