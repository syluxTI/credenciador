import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestApp, type TestApp } from './helpers/index.js';

describe('Swagger (SWAGGER_ENABLED)', () => {
  const apps: TestApp[] = [];
  afterAll(async () => {
    for (const app of apps) await app.close();
  });

  it('desligado por padrão: /api/docs não existe', async () => {
    const ctx = await createTestApp();
    apps.push(ctx);
    await request(ctx.server).get('/api/docs').expect(404);
    await request(ctx.server).get('/api/docs-json').expect(404);
  });

  it('ligado: OpenAPI gerado dos schemas Zod do contrato, com cookie de sessão e CSRF documentados', async () => {
    const ctx = await createTestApp({ SWAGGER_ENABLED: 'true' });
    apps.push(ctx);
    const ui = await request(ctx.server).get('/api/docs').expect(200);
    expect(ui.headers['content-security-policy']).toContain("'unsafe-inline'"); // só aqui a CSP é relaxada
    const api = await request(ctx.server).get('/api/v1/health');
    expect(api.headers['content-security-policy']).not.toContain("script-src 'self' 'unsafe-inline'");

    const doc = (await request(ctx.server).get('/api/docs-json').expect(200)).body as {
      paths: Record<string, Record<string, { responses: Record<string, unknown>; requestBody?: unknown }>>;
      components: { securitySchemes: Record<string, unknown> };
    };
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/auth/login',
        '/api/v1/auth/session',
        '/api/v1/events/{id}',
        '/api/v1/audit-logs',
        '/api/v1/health',
      ]),
    );
    expect(doc.paths['/api/v1/auth/login']?.['post']?.requestBody).toBeDefined();
    expect(doc.paths['/api/v1/auth/login']?.['post']?.responses['200']).toBeDefined();
    expect(Object.keys(doc.components.securitySchemes)).toEqual(expect.arrayContaining(['cookie', 'csrf']));
  });
});
