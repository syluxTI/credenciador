/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { apiErrorSchema } from '@credenciador/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, API, createStaffUser, createTestApp, loginAs, type TestApp } from './helpers/index.js';

describe('formato de erro (ApiErrorBody) e proteções HTTP', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const expectApiError = (body: unknown): void => {
    const parsed = apiErrorSchema.safeParse(body);
    expect(parsed.success, JSON.stringify(body)).toBe(true);
    expect((body as { requestId?: string }).requestId).toBeTruthy();
  };

  it('404 de rota inexistente sai no formato padrão com requestId', async () => {
    const res = await anonymous(ctx).get('/rota-que-nao-existe').expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    expectApiError(res.body);
    await request(ctx.server).get('/health').expect(404); // sem prefixo /api/v1 não existe
  });

  it('401 sem sessão', async () => {
    const res = await anonymous(ctx).get('/events/current').expect(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    expectApiError(res.body);
  });

  it('422 de validação Zod com details por campo (caminho em notação de ponto)', async () => {
    const { user, password } = await createStaffUser(ctx, 'ADMIN');
    const client = await loginAs(ctx, { identifier: user.email, password });
    const res = await client
      .patch('/events/00000000-0000-7000-8000-000000000000')
      .send({ name: 'x', startsAt: 'ontem' })
      .expect(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details.map((d: { path: string }) => d.path).sort()).toEqual(['name', 'startsAt']);
    expectApiError(res.body);
    // parâmetro de rota inválido também é validado
    const bad = await client.patch('/events/nao-e-uuid').send({ name: 'Novo nome' }).expect(422);
    expect(bad.body.details[0].path).toBe('id');
  });

  it('JSON malformado -> 422; corpo acima do limite -> 413 PAYLOAD_TOO_LARGE', async () => {
    const malformed = await request(ctx.server)
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json')
      .send('{"identifier": ')
      .expect(422);
    expect(malformed.body.code).toBe('VALIDATION_ERROR');
    expectApiError(malformed.body);

    const big = await anonymous(ctx)
      .post('/auth/login')
      .send({ identifier: 'a'.repeat(200_000), password: 'x' })
      .expect(413);
    expect(big.body).toMatchObject({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });
    expectApiError(big.body);
  });

  it('erro inesperado vira 500 INTERNAL_ERROR genérico, sem stack nem mensagem interna', async () => {
    await ctx.prisma.$executeRawUnsafe('ALTER TABLE events RENAME TO events_tmp');
    try {
      const res = await anonymous(ctx).get('/public/config').expect(500);
      expect(res.body).toMatchObject({ statusCode: 500, code: 'INTERNAL_ERROR' });
      expect(JSON.stringify(res.body)).not.toMatch(/events|stack|prisma|relation/i);
      expectApiError(res.body);
    } finally {
      await ctx.prisma.$executeRawUnsafe('ALTER TABLE events_tmp RENAME TO events');
    }
  });

  it('o X-Request-Id seguro do proxy é reaproveitado; valor malicioso é descartado', async () => {
    const ok = await anonymous(ctx).get('/events/current').set('X-Request-Id', 'req-abc12345-xyz');
    expect(ok.body.requestId).toBe('req-abc12345-xyz');
    expect(ok.headers['x-request-id']).toBe('req-abc12345-xyz');
    const bad = await anonymous(ctx).get('/events/current').set('X-Request-Id', 'a b;<script>');
    expect(bad.body.requestId).not.toContain('<script>');
  });
});

describe('limite geral de requisições (throttler)', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp({
      THROTTLE_ANON_PER_MINUTE: '5',
      THROTTLE_USER_PER_MINUTE: '8',
      THROTTLE_IP_CEILING_PER_MINUTE: '1000',
    });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('anônimo: 429 RATE_LIMITED com retryAfterSeconds depois do limite; health fica de fora', async () => {
    for (let i = 0; i < 5; i++) await anonymous(ctx).get('/public/config').expect(200);
    const res = await anonymous(ctx).get('/public/config').expect(429);
    expect(res.body).toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' });
    expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(res.body.requestId).toBeTruthy();
    expect(res.headers['retry-after']).toBeTruthy();
    await anonymous(ctx).get('/health').expect(200);
  });
});
