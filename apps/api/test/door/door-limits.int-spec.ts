/* eslint-disable @typescript-eslint/no-unsafe-member-access -- o corpo das respostas do supertest é `any` */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createEvent,
  createStaffUser,
  createTestApp,
  createTicket,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

describe('porta: evento inativo e limites de taxa (docs/04 §8.5)', () => {
  let ctx: TestApp;
  let ana: TestClient;
  let bruno: TestClient;
  const manual = (client: TestClient, ticketId: string) =>
    client.post('/tickets/validate').send({ method: 'MANUAL', ticketId, requestId: randomUUID() });

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
    const a = await createStaffUser(ctx, 'CREDENTIALER');
    ana = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const b = await createStaffUser(ctx, 'CREDENTIALER');
    bruno = await loginAs(ctx, { identifier: b.user.email, password: b.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('MANUAL: 30/min por usuário; a 31ª devolve 429 com retryAfterSeconds; QR/código têm balde próprio', async () => {
    const { ticket } = await createTicket(ctx);
    for (let i = 0; i < 30; i += 1) await manual(ana, ticket.id).expect(200);
    const res = await manual(ana, ticket.id).expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    expect(res.body.retryAfterSeconds ?? res.body.meta?.retryAfterSeconds ?? res.body.details).toBeDefined();
    // Outro usuário não é afetado, e o balde de QR/código do mesmo usuário continua livre.
    await manual(bruno, ticket.id).expect(200);
    const qr = await ana.post('/tickets/validate').send({ method: 'QR', payload: 'XYZ', requestId: randomUUID() });
    expect(qr.status).toBe(200);
  });

  it('segunda leitura traz secondsSinceFirstValidation', async () => {
    const { ticket } = await createTicket(ctx);
    await manual(bruno, ticket.id).expect(200);
    const again = await manual(bruno, ticket.id).expect(200);
    expect(again.body.outcome).toBe('ALREADY_USED');
    expect(again.body.secondsSinceFirstValidation).toBeGreaterThanOrEqual(0);
  });

  it('evento arquivado: 409 EVENT_NOT_ACTIVE e nada é gravado', async () => {
    const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
    const { ticket } = await createTicket(ctx, { event });
    await ctx.prisma.event.update({ where: { id: event.id }, data: { status: 'ARCHIVED' } });
    const res = await manual(bruno, ticket.id).expect(409);
    expect(res.body.code).toBe('EVENT_NOT_ACTIVE');
    expect(await ctx.prisma.ticketValidation.count({ where: { ticketId: ticket.id } })).toBe(0);
    await ctx.prisma.event.update({ where: { id: event.id }, data: { status: 'ACTIVE' } });
  });
});
