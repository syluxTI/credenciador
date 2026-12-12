import { z } from 'zod';
import { dateOnlySchema, isoDateTimeSchema, positiveCentsSchema } from '../fields.js';
import { productLogoKeySchema } from './products.js';

/**
 * META GLOBAL (F12) — Home.dc.html, Painel.dc.html e Telao.dc.html (barra de energia: buildEnergySegments).
 *
 *   GET    /goal                    ALL_STAFF → GoalStatus
 *   POST   /goal/milestones         ADMIN CreateMilestoneRequest → 201 Milestone      (auditoria goal.milestone_created)
 *   PATCH  /goal/milestones/:id     ADMIN UpdateMilestoneRequest → Milestone          (marco atingido: só o prêmio)
 *   DELETE /goal/milestones/:id     ADMIN → 204                                       (marco atingido → MILESTONE_REACHED)
 *   SSE: meta:atualizada (após cada venda paga ou cancelamento/estorno aprovado) · meta:marco (cruzou um marco)
 *
 * Valor pago = Σ (total_cents − refunded_cents) dos pedidos PAID/CONTRACT_SIGNED com paid_at (dia no fuso do evento)
 * dentro da janela goalWindowStart..goalWindowEnd. Valor total do contrato, independente do parcelamento.
 * Cancelamento aprovado desconta. Prêmios cumulativos. reached_at grava a PRIMEIRA vez que o pago cruzou o marco (não é
 * desfeito por cancelamento posterior). Ao cruzar: aviso MILESTONE para todos ("Batemos R$ {valor}! {premio}
 * desbloqueado.") respeitando notifyMilestone no push, e telão em modo comemoração.
 * Recalcular é serializado por evento (pg_advisory_xact_lock) e disparado por evento de domínio interno
 * (sale.paid / order.refunded / order.canceled), nunca pelo cliente.
 * Os valores e prêmios dos marcos são dados internos: entram por carga no banco (admin), nunca pelo repositório.
 */

export const milestoneSchema = z.object({
  id: z.uuid(),
  amountCents: z.number().int(),
  prize: z.string(),
  sortOrder: z.number().int(),
  reachedAt: isoDateTimeSchema.nullable(),
  /** Índice do segmento-marco na barra de 40 (milestoneSegmentIndex). */
  segmentIndex: z.number().int(),
});
export type Milestone = z.infer<typeof milestoneSchema>;

export const lastSaleSchema = z.object({
  orderId: z.uuid(),
  /** null = venda sem credenciamento ("Nova venda de Vanguard no caixa"). */
  sellerDisplayName: z.string().nullable(),
  sellerPhotoUrl: z.string().nullable(),
  /** "Vanguard" (primeiro produto) ou "Vanguard + 1". */
  productLabel: z.string(),
  totalCents: z.number().int(),
  paidAt: isoDateTimeSchema,
});
export type LastSale = z.infer<typeof lastSaleSchema>;

export const goalStatusSchema = z.object({
  eventId: z.uuid(),
  windowStart: dateOnlySchema.nullable(),
  windowEnd: dateOnlySchema.nullable(),
  paidCents: z.number().int(),
  paidOrders: z.number().int(),
  paidItems: z.number().int(),
  /** Último marco (fim da barra); null sem marcos cadastrados. */
  targetCents: z.number().int().nullable(),
  milestones: z.array(milestoneSchema),
  nextMilestone: z
    .object({
      id: z.uuid(),
      amountCents: z.number().int(),
      prize: z.string(),
      remainingCents: z.number().int(),
    })
    .nullable(),
  /** "cerca de 16 Vanguards": ceil(restante / preço parcelado (ou à vista) do produto de referência do evento). */
  referenceProduct: z
    .object({ id: z.uuid(), name: z.string(), logoKey: productLogoKeySchema.nullable(), unitCents: z.number().int() })
    .nullable(),
  remainingInReferenceUnits: z.number().int().nullable(),
  /** Ritmo: pago na última hora e média por hora das últimas 3 h. Projeção linear até o fim da janela. */
  pace: z.object({
    lastHourCents: z.number().int(),
    perHourCents: z.number().int(),
  }),
  projectionCents: z.number().int().nullable(),
  lastSale: lastSaleSchema.nullable(),
  updatedAt: isoDateTimeSchema,
});
export type GoalStatus = z.infer<typeof goalStatusSchema>;

export const createMilestoneRequestSchema = z.object({
  amountCents: positiveCentsSchema,
  prize: z.string().trim().min(2, 'Informe o prêmio').max(200, 'Prêmio muito longo'),
  sortOrder: z.number().int().min(0).max(100).optional(),
});
export type CreateMilestoneRequest = z.infer<typeof createMilestoneRequestSchema>;

export const updateMilestoneRequestSchema = z
  .object({
    amountCents: positiveCentsSchema.optional(),
    prize: z.string().trim().min(2).max(200).optional(),
    sortOrder: z.number().int().min(0).max(100).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Nenhuma alteração informada',
  });
export type UpdateMilestoneRequest = z.infer<typeof updateMilestoneRequestSchema>;
