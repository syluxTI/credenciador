import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/modules/audit/audit.service.js';
import { parseCatalog, replaceCatalog } from '../../src/cli/lib/catalog-replace.js';
import { createCustomer, createEvent, createStaffUser, createTestApp, type TestApp } from '../helpers/index.js';

const product = (name: string, cash: number, extra: Record<string, unknown> = {}) => ({
  name,
  logoKey: null,
  description: `Descrição de ${name}`,
  cashPriceCents: cash,
  deliverables: ['Entrega 1'],
  ...extra,
});

describe('CLI: catalog-replace (troca o cardápio)', () => {
  let ctx: TestApp;
  let cli: { prisma: TestApp['prisma']; audit: AuditService };

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
    cli = { prisma: ctx.prisma, audit: new AuditService(ctx.prisma) };
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('valida a entrada (schema do POST /products, nomes repetidos, referência da meta)', () => {
    expect(() => parseCatalog({ products: [product('A', 0)] })).toThrow(/produto 1 inválido/);
    expect(() => parseCatalog({ products: [product('Igual', 100), product('igual', 200)] })).toThrow(/repetido/);
    expect(() => parseCatalog({ goalReference: 'Outro', products: [product('Um', 100)] })).toThrow(/goalReference/);
  });

  it('o cardápio interno (dados-internos), quando presente, é válido', () => {
    const file = resolve(process.cwd(), '../../dados-internos/cardapio-black-friday-2026.json');
    if (!existsSync(file)) return;
    const parsed = parseCatalog(JSON.parse(readFileSync(file, 'utf8')) as unknown);
    expect(parsed.entries.length).toBeGreaterThan(0);
  });

  it('atualiza por nome/apelido, cria, remove sem pedidos, desativa com pedidos e ajusta a meta', async () => {
    const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
    const seller = await createStaffUser(ctx, 'SELLER');
    const customer = await createCustomer(ctx);
    const mk = (name: string) =>
      ctx.prisma.product.create({ data: { eventId: event.id, name, cashPriceCents: 1000, deliverables: [] } });
    const vanguard = await mk('Vanguard I.E');
    const oldSold = await mk('Antigo Vendido');
    const oldFree = await mk('Antigo Sem Venda');
    await ctx.prisma.order.create({
      data: {
        eventId: event.id, customerId: customer.id, channel: 'SELLER', status: 'CLOSED', sellerId: seller.user.id,
        createdById: seller.user.id, subtotalCents: 1000, totalCents: 1000, closedAt: new Date(),
        items: { create: { productId: oldSold.id, condition: 'CASH', unitPriceCents: 1000 } },
      },
    });
    await ctx.prisma.event.update({ where: { id: event.id }, data: { goalReferenceProductId: oldFree.id } });

    const input = parseCatalog({
      goalReference: 'Vanguard',
      products: [
        { ...product('Vanguard', 4_420_000, { logoKey: 'vanguard', installmentPriceCents: 4_810_000, maxInstallments: 12 }), aliases: ['Vanguard I.E'] },
        product('Maestro', 500_000),
      ],
    });
    const dry = await replaceCatalog(cli, input, { dryRun: true });
    expect(dry).toMatchObject({ created: 1, updated: 1, deleted: 1, deactivated: 1 });
    expect(dry.before.find((p) => p.name === 'Antigo Sem Venda')?.goalReference).toBe(true);
    expect(await ctx.prisma.product.count({ where: { eventId: event.id } })).toBe(3);

    await replaceCatalog(cli, input, { dryRun: false });
    const after = await ctx.prisma.product.findMany({ where: { eventId: event.id }, orderBy: { name: 'asc' } });
    expect(after.map((p) => [p.name, p.isActive])).toEqual([
      ['Antigo Vendido', false],
      ['Maestro', true],
      ['Vanguard', true],
    ]);
    const updated = after.find((p) => p.name === 'Vanguard');
    expect(updated).toMatchObject({ id: vanguard.id, cashPriceCents: 4_420_000, logoKey: 'vanguard', maxInstallments: 12 });
    expect((await ctx.prisma.event.findUniqueOrThrow({ where: { id: event.id } })).goalReferenceProductId).toBe(vanguard.id);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'product.deleted' } })).toBe(1);

    const again = await replaceCatalog(cli, input, { dryRun: false });
    expect(again).toMatchObject({ created: 0, updated: 2, deleted: 0, deactivated: 1 });
  });
});
