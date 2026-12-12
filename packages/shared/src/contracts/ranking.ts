import { z } from 'zod';
import { orderStatusSchema, rankingSortSchema, reportPeriodSchema } from '../enums.js';
import { dateOnlySchema, isoDateTimeSchema } from '../fields.js';
import { productRefSchema } from './products.js';

/**
 * RANKING E MINHAS VENDAS (F13) — Ranking.dc.html, MinhasVendas.dc.html, Home.dc.html ("4º · Sua posição"),
 * Telao.dc.html (top 5) e Painel.dc.html.
 *
 *   GET /ranking       ALL_STAFF RankingQuery → Ranking
 *   GET /sales/mine    MY_SALES (SELLER|LEADER|ADMIN) MySalesQuery → MySales
 *
 * Ranking: base PAGA (mesmo critério da meta): pedidos PAID/CONTRACT_SIGNED com tag (seller_id não nulo), valor =
 * total − estornos, quantidade = itens; período pelo paid_at. Ordenação por valor ou por quantidade (critério oficial a
 * definir pela diretoria). Desempate: valor/quantidade, depois quem chegou primeiro (menor paid_at do último pedido).
 * Pessoas DEACTIVATED continuam no ranking (vendas creditadas).
 * Minhas vendas: "vendido" = pedidos com MINHA tag fechados no período (closed_at; exclui CANCELED); "pago" = pagos no
 * período (paid_at). Gráfico por hora nos dias do evento (barra da hora atual acesa); em POST/ALL, por dia.
 */

export const rankingQuerySchema = z.object({
  period: reportPeriodSchema.default('ALL'),
  sort: rankingSortSchema.default('VALUE'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type RankingQuery = z.infer<typeof rankingQuerySchema>;
export type RankingInput = z.input<typeof rankingQuerySchema>;

export const rankingEntrySchema = z.object({
  position: z.number().int(),
  userId: z.uuid(),
  displayName: z.string(),
  photoUrl: z.string().nullable(),
  paidCents: z.number().int(),
  itemCount: z.number().int(),
  orderCount: z.number().int(),
  isMe: z.boolean(),
});
export type RankingEntry = z.infer<typeof rankingEntrySchema>;

export const rankingSchema = z.object({
  period: reportPeriodSchema,
  sort: rankingSortSchema,
  entries: z.array(rankingEntrySchema),
  /** Linha da pessoa logada (mesmo fora do limite); null se não tem venda paga. */
  me: rankingEntrySchema.nullable(),
  /** "LÍDER AGORA". */
  leader: rankingEntrySchema.nullable(),
  /** "você está a R$ 132 mil" (pela ordenação escolhida: centavos ou itens); null se eu sou o líder ou não tenho venda. */
  gapToLeader: z.number().int().nullable(),
  generatedAt: isoDateTimeSchema,
});
export type Ranking = z.infer<typeof rankingSchema>;

export const mySalesQuerySchema = z.object({
  period: reportPeriodSchema.default('ALL'),
});
export type MySalesQuery = z.infer<typeof mySalesQuerySchema>;

export const salesSeriesPointSchema = z.object({
  /** "9h" (por hora) ou "20/11" (por dia). */
  label: z.string(),
  /** Hora 0-23 (série por hora) ou null. */
  hour: z.number().int().nullable(),
  /** Data (série por dia) ou null. */
  date: dateOnlySchema.nullable(),
  soldCents: z.number().int(),
  /** Barra da hora/dia atual (acesa). */
  isCurrent: z.boolean(),
});
export type SalesSeriesPoint = z.infer<typeof salesSeriesPointSchema>;

export const mySalesOrderSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  status: orderStatusSchema,
  customerName: z.string(),
  itemsLabel: z.string(),
  totalCents: z.number().int(),
  closedAt: isoDateTimeSchema.nullable(),
  paidAt: isoDateTimeSchema.nullable(),
});
export type MySalesOrder = z.infer<typeof mySalesOrderSchema>;

export const mySalesSchema = z.object({
  period: reportPeriodSchema,
  /** "TOTAL VENDIDO". */
  soldCents: z.number().int(),
  paidCents: z.number().int(),
  soldItems: z.number().int(),
  paidItems: z.number().int(),
  /** Posição no ranking por valor do mesmo período (null sem venda paga). */
  rankingPosition: z.number().int().nullable(),
  series: z.array(salesSeriesPointSchema),
  products: z.array(
    z.object({
      product: productRefSchema,
      count: z.number().int(),
      soldCents: z.number().int(),
    }),
  ),
  orders: z.array(mySalesOrderSchema),
  generatedAt: isoDateTimeSchema,
});
export type MySales = z.infer<typeof mySalesSchema>;
