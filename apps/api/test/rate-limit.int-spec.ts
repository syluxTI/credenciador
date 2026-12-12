import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RateLimitService } from '../src/infra/rate-limit/rate-limit.service.js';
import { createTestApp, type TestApp } from './helpers/index.js';

describe('RateLimitService (tabela rate_limits)', () => {
  let ctx: TestApp;
  let limits: RateLimitService;
  beforeAll(async () => {
    ctx = await createTestApp();
    limits = ctx.app.get(RateLimitService);
  });
  afterAll(async () => {
    await ctx.close();
  });

  const rule = { limit: 3, windowSeconds: 60, blockSeconds: 120 };

  it('conta acertos, bloqueia ao atingir o limite e informa o tempo restante', async () => {
    const key = limits.key('teste:a', 'identificador-sensivel');
    const first = await limits.consume(key, rule);
    expect(first).toMatchObject({ allowed: true, hits: 1, blocked: false, retryAfterSeconds: 0 });
    await limits.consume(key, rule);
    const third = await limits.consume(key, rule);
    expect(third).toMatchObject({ allowed: true, hits: 3, blocked: true });
    expect(third.retryAfterSeconds).toBeGreaterThan(100);
    expect(third.retryAfterSeconds).toBeLessThanOrEqual(120);

    const fourth = await limits.consume(key, rule);
    expect(fourth.allowed).toBe(false);
    expect(fourth.hits).toBe(4); // continuam contando, mas são recusados
    expect((await limits.isBlocked(key)).blocked).toBe(true);
  });

  it('blockSeconds = 0 bloqueia até o fim da janela', async () => {
    const key = limits.key('teste:b', 'x');
    for (let i = 0; i < 2; i++) await limits.consume(key, { limit: 2, windowSeconds: 30, blockSeconds: 0 });
    const state = await limits.isBlocked(key);
    expect(state.blocked).toBe(true);
    expect(state.retryAfterSeconds).toBeLessThanOrEqual(30);
  });

  it('limit = 1 bloqueia já no primeiro acerto', async () => {
    const key = limits.key('teste:c', 'x');
    const result = await limits.consume(key, { limit: 1, windowSeconds: 60, blockSeconds: 30 });
    expect(result).toMatchObject({ allowed: true, hits: 1, blocked: true });
    expect((await limits.consume(key, { limit: 1, windowSeconds: 60, blockSeconds: 30 })).allowed).toBe(
      false,
    );
  });

  it('é atômico sob concorrência: 50 acertos simultâneos contam exatamente o limite', async () => {
    const key = limits.key('teste:d', 'x');
    const big = { limit: 20, windowSeconds: 60, blockSeconds: 60 };
    const results = await Promise.all(Array.from({ length: 50 }, () => limits.consume(key, big)));
    expect(results.filter((r) => r.allowed)).toHaveLength(20);
    expect(await ctx.prisma.rateLimit.findUniqueOrThrow({ where: { key } })).toMatchObject({ hits: 50 });
  });

  it('janela expirada reinicia o contador; bloqueio expirado também', async () => {
    const key = limits.key('teste:e', 'x');
    await limits.consume(key, { limit: 5, windowSeconds: 60, blockSeconds: 60 });
    await limits.consume(key, { limit: 5, windowSeconds: 60, blockSeconds: 60 });
    await ctx.prisma.rateLimit.update({
      where: { key },
      data: { windowStart: new Date(Date.now() - 120_000) },
    });
    expect(await limits.consume(key, { limit: 5, windowSeconds: 60, blockSeconds: 60 })).toMatchObject({
      hits: 1,
      blocked: false,
    });

    const blockedKey = limits.key('teste:f', 'x');
    await limits.consume(blockedKey, { limit: 1, windowSeconds: 60, blockSeconds: 60 });
    await ctx.prisma.rateLimit.update({
      where: { key: blockedKey },
      data: { blockedUntil: new Date(Date.now() - 1000) },
    });
    expect((await limits.isBlocked(blockedKey)).blocked).toBe(false);
    expect(await limits.consume(blockedKey, { limit: 2, windowSeconds: 60, blockSeconds: 60 })).toMatchObject(
      { allowed: true, hits: 1, blocked: false },
    );
  });

  it('reset limpa o contador', async () => {
    const key = limits.key('teste:g', 'x');
    await limits.consume(key, { limit: 1, windowSeconds: 60, blockSeconds: 60 });
    await limits.reset(key);
    expect((await limits.isBlocked(key)).blocked).toBe(false);
    expect(await ctx.prisma.rateLimit.count({ where: { key } })).toBe(0);
  });

  it('as chaves usam hash: o valor sensível nunca aparece', () => {
    const key = limits.key('login:id', '52998224725');
    expect(key).toMatch(/^login:id:[0-9a-f]{32}$/);
    expect(key).not.toContain('52998224725');
    expect(limits.key('login:id', '52998224725')).toBe(key);
    expect(limits.key('login:id', '52998224726')).not.toBe(key);
  });
});
