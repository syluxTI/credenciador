import { readFileSync } from 'node:fs';
import { createProductRequestSchema, normalizeKey, type CreateProductRequest } from '@credenciador/shared';
import { z } from 'zod';
import type { CliContext } from '../context.js';

/** Entrada: produtos no formato de POST /products, mais apelidos para casar com o cardápio antigo. */
const catalogInputSchema = z.object({
  /** Nome (do cardápio novo) do produto de referência da meta ("faltam N vendas de ..."). */
  goalReference: z.string().trim().min(1).nullable().optional(),
  products: z
    .array(z.looseObject({ aliases: z.array(z.string().trim().min(1)).default([]) }))
    .min(1)
    .max(60),
});

export interface CatalogEntry {
  product: CreateProductRequest;
  aliases: string[];
}

export interface CatalogInput {
  goalReference: string | null;
  entries: CatalogEntry[];
}

export function parseCatalog(raw: unknown): CatalogInput {
  const input = catalogInputSchema.parse(raw);
  const entries = input.products.map(({ aliases, ...rest }, index) => {
    const parsed = createProductRequestSchema.safeParse(rest);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw new Error(`produto ${index + 1} inválido: ${issues}`);
    }
    return { product: parsed.data, aliases };
  });
  const keys = new Set<string>();
  for (const { product } of entries) {
    const key = normalizeKey(product.name);
    if (keys.has(key)) throw new Error(`nome repetido no cardápio novo: "${product.name}"`);
    keys.add(key);
  }
  if (input.goalReference && !keys.has(normalizeKey(input.goalReference))) {
    throw new Error(`goalReference "${input.goalReference}" não está no cardápio novo`);
  }
  return { goalReference: input.goalReference ?? null, entries };
}

export function readCatalog(file: string | undefined, env: NodeJS.ProcessEnv): CatalogInput {
  const text = file ? readFileSync(file, 'utf8') : Buffer.from(env['CATALOG_JSON_B64'] ?? '', 'base64').toString('utf8');
  if (!text.trim()) throw new Error('informe --file <caminho.json> ou a variável CATALOG_JSON_B64.');
  return parseCatalog(JSON.parse(text) as unknown);
}

export interface CatalogReplaceResult {
  dryRun: boolean;
  before: { name: string; active: boolean; orderItems: number; goalReference: boolean }[];
  plan: string[];
  created: number;
  updated: number;
  deleted: number;
  deactivated: number;
  goalReference: string | null;
}

const ACTOR = { label: 'CLI catalog-replace' } as const;

function productData(p: CreateProductRequest) {
  return {
    name: p.name,
    logoKey: p.logoKey ?? null,
    description: p.description ?? null,
    cashPriceCents: p.cashPriceCents,
    installmentPriceCents: p.installmentPriceCents ?? null,
    maxInstallments: p.maxInstallments ?? null,
    listCashPriceCents: p.listCashPriceCents ?? null,
    listInstallmentPriceCents: p.listInstallmentPriceCents ?? null,
    deliverables: p.deliverables,
    seats: p.seats ?? null,
    validUntil: p.validUntil ? new Date(p.validUntil) : null,
    isActive: p.isActive,
    sortOrder: p.sortOrder,
  };
}

/**
 * Troca o cardápio do evento padrão pelo informado. Produto antigo com o mesmo nome (ou apelido) é ATUALIZADO no lugar
 * (mantém id, pedidos, logo enviado e a referência da meta); os novos são criados; os antigos que sobram são REMOVIDOS
 * se não têm pedidos, ou DESATIVADOS se têm (o histórico continua). Tudo auditado e numa transação.
 */
export async function replaceCatalog(
  ctx: Pick<CliContext, 'prisma' | 'audit'>,
  input: CatalogInput,
  options: { dryRun: boolean },
): Promise<CatalogReplaceResult> {
  const { prisma, audit } = ctx;
  return prisma.$transaction(
    async (tx) => {
      const event = await tx.event.findFirstOrThrow({ where: { isDefault: true } });
      const existing = await tx.product.findMany({
        where: { eventId: event.id },
        include: { _count: { select: { orderItems: true } } },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      const result: CatalogReplaceResult = {
        dryRun: options.dryRun,
        before: existing.map((p) => ({
          name: p.name,
          active: p.isActive,
          orderItems: p._count.orderItems,
          goalReference: p.id === event.goalReferenceProductId,
        })),
        plan: [],
        created: 0,
        updated: 0,
        deleted: 0,
        deactivated: 0,
        goalReference: input.goalReference,
      };

      // Casamento: primeiro pelo nome exato (normalizado), depois pelos apelidos.
      const free = new Map(existing.map((p) => [p.id, p]));
      const match = new Map<number, (typeof existing)[number]>();
      for (const [index, { product }] of input.entries.entries()) {
        const found = [...free.values()].find((p) => normalizeKey(p.name) === normalizeKey(product.name));
        if (found) {
          match.set(index, found);
          free.delete(found.id);
        }
      }
      for (const [index, { aliases }] of input.entries.entries()) {
        if (match.has(index)) continue;
        const keys = new Set(aliases.map((a) => normalizeKey(a)));
        const found = [...free.values()].find((p) => keys.has(normalizeKey(p.name)));
        if (found) {
          match.set(index, found);
          free.delete(found.id);
        }
      }

      // Sobras primeiro: liberam nomes antes das renomeações.
      for (const old of free.values()) {
        if (old._count.orderItems > 0) {
          result.deactivated++;
          result.plan.push(`desativar "${old.name}" (tem ${old._count.orderItems} item(ns) em pedidos)`);
          if (options.dryRun) continue;
          await tx.product.update({ where: { id: old.id }, data: { isActive: false } });
          await audit.record(
            {
              action: 'product.updated',
              outcome: 'SUCCESS',
              actor: ACTOR,
              entityType: 'product',
              entityId: old.id,
              metadata: { fields: ['isActive'], source: 'catalog-replace' },
            },
            tx,
          );
        } else {
          result.deleted++;
          result.plan.push(`remover "${old.name}"`);
          if (options.dryRun) continue;
          await tx.product.delete({ where: { id: old.id } });
          await audit.record(
            {
              action: 'product.deleted',
              outcome: 'SUCCESS',
              actor: ACTOR,
              entityType: 'product',
              entityId: old.id,
              metadata: { name: old.name, source: 'catalog-replace' },
            },
            tx,
          );
        }
      }

      const idsByKey = new Map<string, string>();
      for (const [index, { product }] of input.entries.entries()) {
        const old = match.get(index);
        if (old) {
          result.updated++;
          result.plan.push(old.name === product.name ? `atualizar "${product.name}"` : `atualizar "${old.name}" → "${product.name}"`);
          idsByKey.set(normalizeKey(product.name), old.id);
          if (options.dryRun) continue;
          await tx.product.update({ where: { id: old.id }, data: productData(product) });
          await audit.record(
            {
              action: 'product.updated',
              outcome: 'SUCCESS',
              actor: ACTOR,
              entityType: 'product',
              entityId: old.id,
              metadata: { fields: Object.keys(productData(product)), source: 'catalog-replace' },
            },
            tx,
          );
        } else {
          result.created++;
          result.plan.push(`criar "${product.name}"`);
          if (options.dryRun) continue;
          const created = await tx.product.create({ data: { eventId: event.id, ...productData(product) } });
          idsByKey.set(normalizeKey(product.name), created.id);
          await audit.record(
            {
              action: 'product.created',
              outcome: 'SUCCESS',
              actor: ACTOR,
              entityType: 'product',
              entityId: created.id,
              metadata: { source: 'catalog-replace' },
            },
            tx,
          );
        }
      }

      if (input.goalReference) {
        result.plan.push(`referência da meta → "${input.goalReference}"`);
        if (!options.dryRun) {
          const id = idsByKey.get(normalizeKey(input.goalReference)) ?? null;
          await tx.event.update({ where: { id: event.id }, data: { goalReferenceProductId: id } });
          await audit.record(
            {
              action: 'event.updated',
              outcome: 'SUCCESS',
              actor: ACTOR,
              entityType: 'event',
              entityId: event.id,
              metadata: { fields: ['goalReferenceProductId'], source: 'catalog-replace' },
            },
            tx,
          );
        }
      }
      return result;
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
}

export function summarizeCatalogReplace(r: CatalogReplaceResult): string[] {
  return [
    r.dryRun ? 'SIMULAÇÃO (--dry-run): nada foi gravado.' : 'Aplicado.',
    `cardápio atual (${r.before.length}):`,
    ...r.before.map(
      (p) =>
        `  - "${p.name}" ${p.active ? 'ativo' : 'inativo'}, itens em pedidos: ${p.orderItems}${p.goalReference ? ', referência da meta' : ''}`,
    ),
    'plano:',
    ...r.plan.map((line) => `  - ${line}`),
    `criados: ${r.created} · atualizados: ${r.updated} · removidos: ${r.deleted} · desativados: ${r.deactivated}`,
  ];
}
