import { normalizeKey } from '@credenciador/shared';
import type { CliContext } from '../../context.js';
import { TEST_LABEL_PREFIX } from '../test-data/marks.js';
import type { EventData } from './schema.js';

export interface LoadOptions {
  dryRun: boolean;
  overwriteKnowledge: boolean;
}

export interface Tally {
  created: number;
  updated: number;
  unchanged: number;
  deleted: number;
}
export interface LoadResult {
  event: 'updated' | 'unchanged' | 'skipped';
  categories: Tally;
  products: Tally;
  milestones: Tally;
  knowledge: 'written' | 'unchanged' | 'kept' | 'skipped';
  knowledgeLength: number;
  reachedReal: number[];
  warnings: string[];
}

const tally = (): Tally => ({ created: 0, updated: 0, unchanged: 0, deleted: 0 });
const sameDay = (a: Date | null, b: string | null): boolean => (a ? a.toISOString().slice(0, 10) : null) === b;
const day = (value: string): Date => new Date(`${value}T00:00:00Z`);

/** Carrega os dados reais do evento (idempotente, uma transação). `dryRun` desfaz tudo ao final. */
export async function loadEventData(ctx: CliContext, data: EventData, options: LoadOptions): Promise<LoadResult> {
  const { prisma, audit } = ctx;
  const actor = { label: 'CLI event-data' };
  const base = { outcome: 'SUCCESS' as const, actor };
  const rollback = new Error('dry-run');

  const run = async (): Promise<LoadResult> =>
    prisma.$transaction(
      async (tx) => {
        const event = await tx.event.findFirst({ where: { isDefault: true } });
        if (!event) throw new Error('Não há evento padrão: rode o bootstrap antes.');
        const result: LoadResult = {
          event: 'skipped',
          categories: tally(),
          products: tally(),
          milestones: tally(),
          knowledge: 'skipped',
          knowledgeLength: 0,
          reachedReal: [],
          warnings: [],
        };

        // Categorias de ingresso
        for (const name of data.ticketCategories ?? []) {
          const nameKey = normalizeKey(name);
          const row = await tx.ticketCategory.findUnique({ where: { eventId_nameKey: { eventId: event.id, nameKey } } });
          if (!row) {
            await tx.ticketCategory.create({ data: { eventId: event.id, name, nameKey } });
            result.categories.created += 1;
          } else if (row.name !== name) {
            await tx.ticketCategory.update({ where: { id: row.id }, data: { name } });
            result.categories.updated += 1;
          } else result.categories.unchanged += 1;
        }

        // Produtos
        for (const p of data.products ?? []) {
          const fields = {
            logoKey: p.logoKey ?? null,
            description: p.description ?? null,
            cashPriceCents: p.cashPriceCents,
            installmentPriceCents: p.installmentPriceCents ?? null,
            maxInstallments: p.maxInstallments ?? null,
            listCashPriceCents: p.listCashPriceCents ?? null,
            listInstallmentPriceCents: p.listInstallmentPriceCents ?? null,
            deliverables: p.deliverables ?? [],
            seats: p.seats ?? null,
            validUntil: p.validUntil ? new Date(p.validUntil) : null,
            ...(p.isActive !== undefined ? { isActive: p.isActive } : {}),
            ...(p.sortOrder !== undefined ? { sortOrder: p.sortOrder } : {}),
          };
          const row = await tx.product.findUnique({ where: { eventId_name: { eventId: event.id, name: p.name } } });
          if (!row) {
            const created = await tx.product.create({ data: { eventId: event.id, name: p.name, ...fields } });
            await audit.record(
              { ...base, action: 'product.created', entityType: 'product', entityId: created.id, eventId: event.id, metadata: { source: 'event-data' } },
              tx,
            );
            result.products.created += 1;
            continue;
          }
          const changed = Object.entries(fields).filter(([key, value]) => {
            const current = (row as Record<string, unknown>)[key];
            if (value instanceof Date) return (current as Date | null)?.getTime() !== value.getTime();
            if (Array.isArray(value)) return JSON.stringify(current) !== JSON.stringify(value);
            return current !== value;
          });
          if (changed.length === 0) {
            result.products.unchanged += 1;
            continue;
          }
          await tx.product.update({ where: { id: row.id }, data: fields });
          await audit.record(
            {
              ...base,
              action: 'product.updated',
              entityType: 'product',
              entityId: row.id,
              eventId: event.id,
              metadata: { source: 'event-data', fields: changed.map(([key]) => key) },
            },
            tx,
          );
          result.products.updated += 1;
        }

        // Evento
        if (data.event) {
          const e = data.event;
          const patch: Record<string, unknown> = {};
          if (e.name !== undefined && e.name !== event.name) patch['name'] = e.name;
          if (e.venue !== undefined && e.venue !== event.venue) patch['venue'] = e.venue;
          if (e.cashierLocation !== undefined && e.cashierLocation !== event.cashierLocation) patch['cashierLocation'] = e.cashierLocation;
          if (e.capacity !== undefined && e.capacity !== event.capacity) patch['capacity'] = e.capacity;
          if (e.days && JSON.stringify(event.days.map((d) => d.toISOString().slice(0, 10))) !== JSON.stringify(e.days)) {
            patch['days'] = e.days.map(day);
          }
          if (e.goalWindowStart !== undefined && !sameDay(event.goalWindowStart, e.goalWindowStart)) patch['goalWindowStart'] = day(e.goalWindowStart);
          if (e.goalWindowEnd !== undefined && !sameDay(event.goalWindowEnd, e.goalWindowEnd)) patch['goalWindowEnd'] = day(e.goalWindowEnd);
          if (e.goalReferenceProduct !== undefined) {
            const ref = await tx.product.findUnique({ where: { eventId_name: { eventId: event.id, name: e.goalReferenceProduct } } });
            if (!ref) throw new Error(`goalReferenceProduct "${e.goalReferenceProduct}" não existe entre os produtos do evento.`);
            if (ref.id !== event.goalReferenceProductId) patch['goalReferenceProductId'] = ref.id;
          }
          if (Object.keys(patch).length === 0) result.event = 'unchanged';
          else {
            await tx.event.update({ where: { id: event.id }, data: patch });
            await audit.record(
              { ...base, action: 'event.updated', entityType: 'event', entityId: event.id, eventId: event.id, metadata: { source: 'event-data', fields: Object.keys(patch) } },
              tx,
            );
            result.event = 'updated';
          }
        }

        // Marcos
        if (data.milestones) {
          for (const m of data.milestones) {
            const row = await tx.goalMilestone.findUnique({ where: { eventId_amountCents: { eventId: event.id, amountCents: m.amountCents } } });
            if (!row) {
              const created = await tx.goalMilestone.create({
                data: { eventId: event.id, amountCents: m.amountCents, prize: m.prize, sortOrder: m.sortOrder ?? 0 },
              });
              await audit.record(
                { ...base, action: 'goal.milestone_created', entityType: 'goal_milestone', entityId: created.id, eventId: event.id, metadata: { source: 'event-data', amountCents: m.amountCents } },
                tx,
              );
              result.milestones.created += 1;
            } else if (row.prize !== m.prize || (m.sortOrder !== undefined && row.sortOrder !== m.sortOrder)) {
              await tx.goalMilestone.update({
                where: { id: row.id },
                data: { prize: m.prize, ...(m.sortOrder !== undefined ? { sortOrder: m.sortOrder } : {}) },
              });
              await audit.record(
                { ...base, action: 'goal.milestone_updated', entityType: 'goal_milestone', entityId: row.id, eventId: event.id, metadata: { source: 'event-data', amountCents: m.amountCents } },
                tx,
              );
              result.milestones.updated += 1;
            } else result.milestones.unchanged += 1;
          }
          // Marcos de teste ainda não atingidos saem quando há marcos reais.
          if (data.milestones.length > 0) {
            const stale = await tx.goalMilestone.findMany({
              where: { eventId: event.id, reachedAt: null, prize: { startsWith: TEST_LABEL_PREFIX } },
            });
            for (const row of stale) {
              await tx.goalMilestone.delete({ where: { id: row.id } });
              await audit.record(
                { ...base, action: 'goal.milestone_deleted', entityType: 'goal_milestone', entityId: row.id, eventId: event.id, metadata: { source: 'event-data', amountCents: row.amountCents, reason: 'marco de teste' } },
                tx,
              );
              result.milestones.deleted += 1;
            }
            const paid = await tx.$queryRaw<{ paid: bigint | null }[]>`
              SELECT COALESCE(SUM(total_cents - refunded_cents), 0)::bigint AS paid FROM orders
               WHERE event_id = ${event.id}::uuid AND status IN ('PAID', 'CONTRACT_SIGNED')`;
            const paidCents = Number(paid[0]?.paid ?? 0);
            result.reachedReal = data.milestones.map((m) => m.amountCents).filter((a) => a <= paidCents);
            if (result.reachedReal.length > 0) {
              result.warnings.push(
                `${result.reachedReal.length} marco(s) real(is) já estariam atingidos com o valor pago atual; nada foi marcado (a meta recalcula no próximo pagamento).`,
              );
            }
          }
        }

        // Base da Atena
        if (data.assistantKnowledge) {
          const content = data.assistantKnowledge.content;
          result.knowledgeLength = content.length;
          const row = await tx.assistantKnowledge.findUnique({ where: { eventId: event.id } });
          if (row && row.content === content) result.knowledge = 'unchanged';
          else if (row && row.content.trim() !== '' && !options.overwriteKnowledge) {
            result.knowledge = 'kept';
            result.warnings.push('A base da Atena já tem conteúdo diferente: mantida. Use --overwrite-knowledge para substituir.');
          } else {
            await tx.assistantKnowledge.upsert({
              where: { eventId: event.id },
              create: { eventId: event.id, content },
              update: { content },
            });
            await audit.record(
              { ...base, action: 'assistant.knowledge_updated', entityType: 'assistant_knowledge', eventId: event.id, metadata: { source: 'event-data', characterCount: content.length } },
              tx,
            );
            result.knowledge = 'written';
          }
        }

        if (options.dryRun) throw Object.assign(rollback, { result });
        return result;
      },
      { timeout: 60_000 },
    );

  try {
    return await run();
  } catch (error) {
    if (error === rollback) return (error as unknown as { result: LoadResult }).result;
    throw error;
  }
}

export function summarize(result: LoadResult, dryRun: boolean): string[] {
  const t = (name: string, v: Tally): string =>
    `${name}: ${v.created} criado(s), ${v.updated} atualizado(s), ${v.unchanged} inalterado(s)${v.deleted ? `, ${v.deleted} apagado(s)` : ''}`;
  const knowledge = {
    written: `gravada (${result.knowledgeLength} caracteres)`,
    unchanged: `inalterada (${result.knowledgeLength} caracteres)`,
    kept: `mantida (a do arquivo tem ${result.knowledgeLength} caracteres)`,
    skipped: 'não informada',
  }[result.knowledge];
  return [
    dryRun ? 'SIMULAÇÃO (nada foi gravado):' : 'Carga concluída:',
    `Evento: ${{ updated: 'atualizado', unchanged: 'inalterado', skipped: 'não informado' }[result.event]}`,
    t('Categorias', result.categories),
    t('Produtos', result.products),
    t('Marcos', result.milestones),
    `Base da Atena: ${knowledge}`,
    ...result.warnings.map((w) => `AVISO: ${w}`),
  ];
}
