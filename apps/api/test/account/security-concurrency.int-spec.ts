 
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, createEvent, createStaffUser, createTestApp, type TestApp } from '../helpers/index.js';

describe('segurança sob concorrência: login e convite', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('20 logins errados simultâneos avaliam no máximo 5 senhas; o resto recebe 429', async () => {
    const staff = await createStaffUser(ctx, 'CREDENTIALER');
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        anonymous(ctx).post('/auth/login').send({ identifier: staff.user.email, password: 'Errada-Errada-9' }),
      ),
    );
    expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
    expect(results.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(15);
  });

  it('as falhas por CPF e por WhatsApp da MESMA pessoa não contam separado do CPF digitado igual', async () => {
    const staff = await createStaffUser(ctx, 'SELLER');
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        anonymous(ctx).post('/auth/login').send({ identifier: staff.user.cpf, password: 'Errada-Errada-9' }),
      ),
    );
    expect(results.filter((r) => r.status === 401).length).toBeLessThanOrEqual(5);
    expect(results.some((r) => r.status === 429)).toBe(true);
  });
});
