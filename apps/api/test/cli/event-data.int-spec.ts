import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CliContext } from '../../src/cli/context.js';
import { buildTestDataContext } from '../../src/cli/lib/test-data/context.js';
import { loadEventData } from '../../src/cli/lib/event-data/load.js';
import { readEventData } from '../../src/cli/lib/event-data/read.js';
import { TEST_LABEL_PREFIX } from '../../src/cli/lib/test-data/marks.js';
import { createTestDatabase, type TestDatabase } from '../helpers/index.js';

const SECRET_KNOWLEDGE = 'Base inventada da Atena: segredo-xyz-123';
const DATA = {
  event: {
    name: 'Evento Inventado',
    days: ['2026-11-20', '2026-11-21'],
    goalWindowStart: '2026-11-01',
    goalWindowEnd: '2026-11-30',
    capacity: 500,
    venue: 'Local X',
    goalReferenceProduct: 'Produto A',
  },
  ticketCategories: ['VIP', 'Pista'],
  products: [
    { name: 'Produto A', logoKey: 'vanguard', cashPriceCents: 100_000, installmentPriceCents: 120_000, maxInstallments: 12, deliverables: ['a', 'b'], validUntil: '2026-11-30T23:59:00-03:00' },
    { name: 'Produto B', cashPriceCents: 50_000, sortOrder: 2 },
  ],
  milestones: [
    { amountCents: 1_000_000, prize: 'Prêmio inventado 1', sortOrder: 1 },
    { amountCents: 2_000_000, prize: 'Prêmio inventado 2', sortOrder: 2 },
  ],
  assistantKnowledge: { content: SECRET_KNOWLEDGE },
};
const opts = { dryRun: false, overwriteKnowledge: false };

describe('CLI: event-data', () => {
  let database: TestDatabase;
  let ctx: CliContext;
  let eventId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    ctx = buildTestDataContext({ DATABASE_URL: database.url, NODE_ENV: 'test' }, { needsQrSecret: false });
    await ctx.prisma.$connect();
    const event = await ctx.prisma.event.create({ data: { slug: 'ev-ed', name: 'Evento', isDefault: true } });
    eventId = event.id;
  });
  afterAll(async () => {
    await ctx.prisma.$disconnect();
    await database.drop();
  });

  it('dry-run não grava nada', async () => {
    const result = await loadEventData(ctx, DATA as never, { ...opts, dryRun: true });
    expect(result.products.created).toBe(2);
    expect(await ctx.prisma.product.count()).toBe(0);
    expect(await ctx.prisma.ticketCategory.count()).toBe(0);
    expect(await ctx.prisma.assistantKnowledge.count()).toBe(0);
  });

  it('carga completa, com limpeza dos marcos de teste não atingidos e preservação dos atingidos', async () => {
    const p = ctx.prisma;
    await p.goalMilestone.create({ data: { eventId, amountCents: 111, prize: `${TEST_LABEL_PREFIX}A` } });
    await p.goalMilestone.create({ data: { eventId, amountCents: 222, prize: `${TEST_LABEL_PREFIX}B`, reachedAt: new Date(), reachedPaidCents: 300 } });
    const result = await loadEventData(ctx, DATA as never, opts);
    expect(result).toMatchObject({
      event: 'updated',
      categories: { created: 2 },
      products: { created: 2 },
      milestones: { created: 2, deleted: 1 },
      knowledge: 'written',
    });
    const event = await p.event.findUniqueOrThrow({ where: { id: eventId }, include: { goalReferenceProduct: true } });
    expect(event).toMatchObject({ name: 'Evento Inventado', capacity: 500, venue: 'Local X' });
    expect(event.days.map((d) => d.toISOString().slice(0, 10))).toEqual(['2026-11-20', '2026-11-21']);
    expect(event.goalReferenceProduct?.name).toBe('Produto A');
    expect(await p.goalMilestone.findMany({ select: { amountCents: true }, orderBy: { amountCents: 'asc' } })).toEqual([
      { amountCents: 222 },
      { amountCents: 1_000_000 },
      { amountCents: 2_000_000 },
    ]);
    const audits = await p.auditLog.findMany({ select: { action: true, metadata: true } });
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['event.updated', 'product.created', 'goal.milestone_created', 'goal.milestone_deleted', 'assistant.knowledge_updated']));
    expect(JSON.stringify(audits)).not.toContain('segredo-xyz');
  });

  it('é idempotente e preserva reachedAt', async () => {
    const p = ctx.prisma;
    await p.goalMilestone.update({ where: { eventId_amountCents: { eventId, amountCents: 1_000_000 } }, data: { reachedAt: new Date(), reachedPaidCents: 1_000_001 } });
    const before = await p.auditLog.count();
    const result = await loadEventData(ctx, DATA as never, opts);
    expect(result).toMatchObject({
      event: 'unchanged',
      categories: { created: 0, updated: 0, unchanged: 2 },
      products: { created: 0, updated: 0, unchanged: 2 },
      milestones: { created: 0, updated: 0, deleted: 0, unchanged: 2 },
      knowledge: 'unchanged',
    });
    expect(await p.auditLog.count()).toBe(before);
    const m = await p.goalMilestone.findUniqueOrThrow({ where: { eventId_amountCents: { eventId, amountCents: 1_000_000 } } });
    expect(m.reachedPaidCents).toBe(1_000_001);
  });

  it('atualiza produto alterado e não sobrescreve a base da Atena sem a opção', async () => {
    const changed = { ...DATA, products: [{ ...DATA.products[0], cashPriceCents: 90_000 }], assistantKnowledge: { content: 'Outra base inventada' } };
    const result = await loadEventData(ctx, changed as never, opts);
    expect(result.products.updated).toBe(1);
    expect(result.knowledge).toBe('kept');
    expect(result.warnings.join(' ')).toMatch(/--overwrite-knowledge/);
    expect((await ctx.prisma.assistantKnowledge.findUniqueOrThrow({ where: { eventId } })).content).toBe(SECRET_KNOWLEDGE);
    const over = await loadEventData(ctx, changed as never, { ...opts, overwriteKnowledge: true });
    expect(over.knowledge).toBe('written');
    expect((await ctx.prisma.assistantKnowledge.findUniqueOrThrow({ where: { eventId } })).content).toBe('Outra base inventada');
  });

  it('rejeita JSON inválido sem ecoar o conteúdo', () => {
    const b64 = (s: string): Record<string, string> => ({ EVENT_DATA_JSON_B64: Buffer.from(s).toString('base64') });
    expect(() => readEventData(undefined, b64('{nao é json'))).toThrow(/JSON inválido/);
    expect(() => readEventData(undefined, b64(JSON.stringify({ products: [{ name: 'X', cashPriceCents: 1, logoKey: 'xyz' }] })))).toThrow(/logoKey/);
    expect(() => readEventData(undefined, {})).toThrow(/--file/);
    expect(readEventData(undefined, b64(JSON.stringify(DATA))).products).toHaveLength(2);
  });
});
