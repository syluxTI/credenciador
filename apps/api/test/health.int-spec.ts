/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, createTestApp, type TestApp } from './helpers/index.js';

describe('health', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('GET /health responde 200 com o banco no ar (rota pública, sem sessão)', async () => {
    const res = await anonymous(ctx).get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up', version: expect.any(String) });
    expect(res.body.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('GET /health/live não consulta o banco', async () => {
    const res = await anonymous(ctx).get('/health/live').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('respostas da API não são cacheáveis e trazem cabeçalhos de segurança', async () => {
    const res = await anonymous(ctx).get('/health');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toBeTruthy();
  });
});
