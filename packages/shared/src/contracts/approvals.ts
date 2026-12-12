import { z } from 'zod';
import { approvalKindSchema, approvalStatusSchema, cancellationKindSchema } from '../enums.js';
import { idSchema, isoDateTimeSchema, optionalTextSchema, positiveCentsSchema, reasonSchema } from '../fields.js';
import { paymentSchema } from './payments.js';

/**
 * APROVAÇÕES: desconto e cancelamento (F8, F11, F18) — tela Aprovacoes.dc.html.
 *
 *   POST /orders/:id/discount-requests            SALES|CASHIER (dono do pedido, CASHIER, LEADER, ADMIN)
 *                                                 RequestDiscountRequest → 201 DiscountRequest
 *                                                 (pedido OPEN; um pendente por pedido) SSE: aprovacao:nova
 *   POST /orders/:id/cancellation-requests        CLIENT_DESK RequestCancellationRequest → 201 CancellationRequest
 *                                                 ADMIN (qualquer pedido) e LEADER (pedidos que gere: do time e os seus)
 *                                                 cancelam DIRETO: o pedido nasce APPROVED, decidido por quem pediu
 *                                                 (auditoria cancellation.requested + cancellation.approved; efeitos de
 *                                                 meta, estorno e avisos iguais aos da aprovação). Os demais vão para a fila.
 *                                                 (pedido não OPEN e não CANCELED; um pendente) SSE: aprovacao:nova
 *   POST /discount-requests/:id/withdraw          quem pediu ou ADMIN → DiscountRequest (WITHDRAWN)
 *   POST /cancellation-requests/:id/withdraw      quem pediu ou ADMIN → CancellationRequest (WITHDRAWN)
 *   GET  /approvals                               APPROVERS (LEADER|ADMIN) → ApprovalListResponse
 *                                                 (LEADER: só pedidos de pessoas do próprio time, leader_id = ele)
 *   POST /approvals/discounts/:id/decision        APPROVERS DecideApprovalRequest → DiscountRequest
 *   POST /approvals/cancellations/:id/decision    APPROVERS DecideApprovalRequest → CancellationRequest
 *   POST /approvals/payments/:id/decision         APPROVERS DecidePaymentApprovalRequest → PaymentApproval
 *   POST /cancellation-requests/:id/refund-receipt  CASHIER|ADMIN AttachRefundReceiptRequest → CancellationRequest
 *
 * APROVAÇÃO DE PAGAMENTO (kind PAYMENT): nasce sozinha, PENDENTE, quando os pagamentos quitam o saldo (payments.ts);
 * o pedido fica PAYMENT_REVIEW ("Pago, aguardando aprovação") e NÃO conta na meta, no ranking nem no vendido
 * individual (exceção: pagamento que quita registrado por LÍDER, ou pelo CAIXA em venda que não é dele, vai direto
 * para PAID, ver payments.ts). Uma pendente por pedido. Quem decide: ADMIN (qualquer pedido) ou o LEADER do vendedor (seller.leader_id
 * = ele); venda sem tag → só ADMIN; ninguém decide pedido em que é o vendedor (SELF_APPROVAL_FORBIDDEN).
 *   Aprovar: pedido PAID, paid_at = agora; a venda entra na meta, no ranking e no vendido individual com os mesmos
 *     efeitos que antes aconteciam ao quitar (SSE venda:paga + meta:atualizada + meta:marco, aviso SALE).
 *   Recusar (motivo obrigatório): os pagamentos não recusados do pedido ganham rejectedAt e rejectedInApprovalId
 *     (deixam de abater o saldo; ficam no histórico); o pedido volta para FORM_FILLED (se o formulário foi enviado) ou
 *     CLOSED e reaparece na fila do caixa; o vendedor registra o pagamento certo com outro comprovante.
 *   Pedido cancelado com aprovação de pagamento pendente: a aprovação vira WITHDRAWN.
 *   Pedido que não está mais PAYMENT_REVIEW → ORDER_INVALID_STATE. Já decidida → APPROVAL_ALREADY_DECIDED.
 *   Avisos: aprovacao:nova + aviso APPROVAL_REQUESTED para o líder do vendedor e os ADMINs; a decisão gera
 *   aprovacao:decidida + aviso APPROVAL_DECIDED para o vendedor e para quem registrou o pagamento que quitou.
 *   Auditoria payment.approved / payment.rejected (sem dados do pagador).
 * Regras: desconto do vendedor é 0%; qualquer desconto exige aprovação de LEADER ou ADMIN. Ninguém decide o próprio
 * pedido (SELF_APPROVAL_FORBIDDEN, também CHECK no banco). Líder fora do time → APPROVAL_OUT_OF_SCOPE.
 * Desconto aprovado: orders.discount_bps e total recalculado (applyDiscount); alterar itens depois zera o desconto.
 * Fechar pedido com desconto pendente → DISCOUNT_PENDING.
 * Cancelamento aprovado: TOTAL e EXCHANGE → pedido CANCELED (sai da meta, do ranking e da comissão; nada é apagado);
 * PARTIAL → refunded_cents += refundCents (a meta usa total − estornos). Troca = cancela este pedido; o novo pedido
 * do outro produto é montado normalmente. Estorno com comprovante: anexado depois (REFUND_RECEIPT).
 * Decisões geram aviso para quem pediu (SSE aprovacao:decidida + aviso APPROVAL_DECIDED) e, no cancelamento
 * aprovado, aviso ORDER_CANCELED para vendedor, caixa e admin. Troca de tag NÃO é aprovação: só ADMIN, em orders.ts.
 */

export const requestDiscountRequestSchema = z.object({
  /** Pontos-base: 500 = 5%. */
  percentBps: z.number().int().min(1, 'Informe o desconto').max(10_000, 'Desconto inválido'),
  reason: reasonSchema(300),
});
export type RequestDiscountRequest = z.infer<typeof requestDiscountRequestSchema>;

export const requestCancellationRequestSchema = z
  .object({
    kind: cancellationKindSchema,
    reason: reasonSchema(500),
    /** Obrigatório no PARTIAL; informativo nos demais. */
    refundCents: positiveCentsSchema.nullable().optional(),
  })
  .refine((data) => data.kind !== 'PARTIAL' || (data.refundCents != null && data.refundCents > 0), {
    path: ['refundCents'],
    error: 'Informe o valor a estornar',
  });
export type RequestCancellationRequest = z.infer<typeof requestCancellationRequestSchema>;

export const decideApprovalRequestSchema = z.object({
  approve: z.boolean(),
  note: optionalTextSchema(300).optional(),
});
export type DecideApprovalRequest = z.infer<typeof decideApprovalRequestSchema>;

/** Recusar exige o motivo (vai para o vendedor). */
export const decidePaymentApprovalRequestSchema = decideApprovalRequestSchema.refine(
  (data) => data.approve || (data.note != null && data.note.trim().length > 0),
  { path: ['note'], error: 'Informe o motivo da recusa' },
);
export type DecidePaymentApprovalRequest = z.infer<typeof decidePaymentApprovalRequestSchema>;

export const attachRefundReceiptRequestSchema = z.object({ fileId: idSchema });
export type AttachRefundReceiptRequest = z.infer<typeof attachRefundReceiptRequestSchema>;

const personRefSchema = z.object({ id: z.uuid(), displayName: z.string() });

export const discountRequestSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  orderNumber: z.number().int(),
  percentBps: z.number().int(),
  reason: z.string(),
  status: approvalStatusSchema,
  /** "De R$ 42.000 para R$ 39.900". */
  fromCents: z.number().int(),
  toCents: z.number().int(),
  requestedBy: personRefSchema,
  decidedBy: personRefSchema.nullable(),
  decidedAt: isoDateTimeSchema.nullable(),
  decisionNote: z.string().nullable(),
  createdAt: isoDateTimeSchema,
});
export type DiscountRequest = z.infer<typeof discountRequestSchema>;

export const cancellationRequestSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  orderNumber: z.number().int(),
  kind: cancellationKindSchema,
  reason: z.string(),
  refundCents: z.number().int().nullable(),
  status: approvalStatusSchema,
  requestedBy: personRefSchema,
  decidedBy: personRefSchema.nullable(),
  decidedAt: isoDateTimeSchema.nullable(),
  decisionNote: z.string().nullable(),
  refundReceiptUrl: z.string().nullable(),
  createdAt: isoDateTimeSchema,
});
export type CancellationRequest = z.infer<typeof cancellationRequestSchema>;

export const paymentApprovalSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  orderNumber: z.number().int(),
  status: approvalStatusSchema,
  /** Soma dos pagamentos em análise quando a aprovação nasceu. */
  amountCents: z.number().int(),
  /** Pendente/aprovada: os pagamentos não recusados do pedido. Recusada: os que ESTA aprovação recusou. */
  payments: z.array(paymentSchema),
  /** Quem registrou o pagamento que quitou o saldo. */
  requestedBy: personRefSchema,
  decidedBy: personRefSchema.nullable(),
  decidedAt: isoDateTimeSchema.nullable(),
  /** Motivo da recusa (ou observação da aprovação). */
  decisionNote: z.string().nullable(),
  /** Venda com ENTRADA: total do contrato, saldo e parcelas (null quando o pagamento quitou tudo). */
  downPayment: z
    .object({
      totalCents: z.number().int(),
      balanceCents: z.number().int(),
      balanceInstallments: z.number().int(),
      balanceNote: z.string().nullable(),
    })
    .nullable(),
  createdAt: isoDateTimeSchema,
});
export type PaymentApproval = z.infer<typeof paymentApprovalSchema>;

/** Contexto do pedido mostrado no cartão de aprovação. */
export const approvalOrderContextSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  customerName: z.string(),
  /** "Vanguard à vista". */
  itemsLabel: z.string(),
  sellerDisplayName: z.string().nullable(),
  totalCents: z.number().int(),
});

export const approvalItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('DISCOUNT'), request: discountRequestSchema, order: approvalOrderContextSchema }),
  z.object({ kind: z.literal('CANCELLATION'), request: cancellationRequestSchema, order: approvalOrderContextSchema }),
  z.object({ kind: z.literal('PAYMENT'), request: paymentApprovalSchema, order: approvalOrderContextSchema }),
]);
export type ApprovalItem = z.infer<typeof approvalItemSchema>;

export const listApprovalsQuerySchema = z.object({
  status: z.enum(['PENDING', 'DECIDED']).default('PENDING'),
  kind: approvalKindSchema.optional(),
});
export type ListApprovalsQuery = z.infer<typeof listApprovalsQuerySchema>;

export const approvalListResponseSchema = z.object({
  items: z.array(approvalItemSchema),
  /** "Time Matheus · 2 pedidos" (null para ADMIN). */
  teamLabel: z.string().nullable(),
  pendingCount: z.number().int(),
});
export type ApprovalListResponse = z.infer<typeof approvalListResponseSchema>;
