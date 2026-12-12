import { z } from 'zod';
import { paymentMethodSchema, reconciliationStatusSchema, orderStatusSchema, reportPeriodSchema } from '../enums.js';
import {
  clientRequestIdSchema,
  idSchema,
  isoDateTimeSchema,
  optionalTextSchema,
  positiveCentsSchema,
  searchTermSchema,
} from '../fields.js';
import { pageQuerySchema, paginatedSchema } from '../pagination.js';

/**
 * PAGAMENTOS E COMPROVANTES (F10) — telas Caixa.dc.html e Comprovante.dc.html; conferência em /painel/financeiro.
 *
 *   POST /orders/:id/payments       CLIENT_DESK (SELLER|CASHIER|LEADER|ADMIN) RegisterPaymentRequest
 *                                   → 201 RegisterPaymentResponse (200 com replayed=true se o clientRequestId já foi usado)
 *                                   SSE: pedido:atualizado; quando quita: aprovacao:nova (venda:paga e meta só na APROVAÇÃO)
 *   GET  /payments                  CASHIER|ADMIN → Paginated<PaymentListItem>
 *   POST /payments/:id/reconcile    ADMIN ReconcilePaymentRequest → Payment   (auditoria payment.reconciled)
 *
 * Fluxo: a PWA envia o comprovante por POST /files (purpose PAYMENT_RECEIPT) e depois registra o pagamento com o
 * receiptFileId. FILA OFFLINE: sem internet o aparelho guarda imagem + dados no IndexedDB e reenvia depois, com o
 * MESMO clientRequestId (idempotência por (registrado_por, clientRequestId)) e o mesmo arquivo (sha256 → mesmo id).
 *
 * Regras: comprovante OBRIGATÓRIO (RECEIPT_REQUIRED/RECEIPT_INVALID: arquivo precisa ser PAYMENT_RECEIPT enviado pela
 * mesma pessoa e ainda não usado). Pedido precisa estar CLOSED ou FORM_FILLED (ORDER_INVALID_STATE) e o valor não pode
 * passar do saldo (total − estornos − já pago; pagamento RECUSADO não conta como pago). Quando a soma quita o saldo:
 * status PAYMENT_REVIEW e nasce uma aprovação de pagamento PENDENTE (approvals.ts, kind PAYMENT) para o líder do vendedor
 * ou um ADMIN. Aprovada: PAID, paid_at = hora da aprovação, e só então a venda entra na meta, no ranking e no vendido
 * individual. Recusada: os pagamentos do pedido ficam com rejectedAt (deixam de abater o saldo) e o pedido volta a
 * aguardar pagamento (FORM_FILLED ou CLOSED).
 * EXCEÇÃO: quem quita é LÍDER (inclusive na venda dele) ou CAIXA (em venda que não é dele) → vai direto para PAID
 * (paid_at = agora, ou CONTRACT_SIGNED se o contrato já foi assinado), sem aprovação, com os efeitos de venda paga;
 * sentToReview = false. Só o pagamento registrado pelo VENDEDOR (ou ADMIN) vai para a aprovação. Vendedor só registra pagamento dos próprios pedidos; caixa, líder (time) e admin de todos.
 * Alerta de duplicidade (PAYMENT_POSSIBLE_DUPLICATE, meta.matches): mesmo ID de transação, mesmo arquivo (sha256) ou
 * mesmo valor e forma em ±10 min em outro pedido (pagamentos recusados não entram nessa busca); reenviar com confirmDuplicate=true grava (auditoria
 * payment.duplicate_confirmed). Conferência do admin: REGISTERED → CHECKED | DIVERGENT.
 *
 * ENTRADA E PARCELAS (venda com entrada no evento e o restante parcelado fora do caixa: boleto, Pix mensal etc.):
 *   - Ao registrar o pagamento com `downPayment` ({ balanceInstallments, balanceNote? }) e valor que NÃO quita o saldo, ou
 *     depois, em POST /orders/:id/down-payment (pedido CLOSED/FORM_FILLED com pagamentos que não quitam), o pedido passa a
 *     ser tratado COMO QUITADO para a venda: mesma regra de cima (vendedor/ADMIN → PAYMENT_REVIEW + aprovação com
 *     amountCents = o que foi pago e o plano do saldo; LÍDER/CAIXA → PAID na hora). Na meta, no ranking e no vendido
 *     individual entra o VALOR TOTAL do contrato (total − estornos), como em qualquer venda paga.
 *   - O plano fica no pedido (OrderDetail.balancePlan: entrada, parcelas e observação). Saldo a receber = total − estornos
 *     − pagos (OrderDetail.balanceCents) e aparece no financeiro.
 *   - As PARCELAS seguintes podem ser registradas no próprio pedido mesmo PAID/CONTRACT_SIGNED enquanto houver saldo:
 *     só abatem o saldo (sem aprovação, sem mudar status nem a meta). Valor acima do saldo → 422.
 *   - Recusar a aprovação de uma entrada: pagamentos recusados (como hoje) e o plano do saldo é apagado.
 *   - Auditoria payment.registered (downPayment=true) ou order.down_payment_confirmed.
 */

/** Plano do saldo quando o pagamento registrado é a ENTRADA. */
export const balancePlanInputSchema = z.object({
  /** Em quantas parcelas o restante será pago. */
  balanceInstallments: z.number().int().min(1, 'Informe as parcelas do saldo').max(60, 'No máximo 60 parcelas'),
  /** Como e quando (ex.: "boleto mensal a partir de 10/12"). */
  balanceNote: optionalTextSchema(200).optional(),
});
export type BalancePlanInput = z.infer<typeof balancePlanInputSchema>;

export const registerPaymentRequestSchema = z.object({
  method: paymentMethodSchema,
  amountCents: positiveCentsSchema,
  installments: z.number().int().min(1).max(36).default(1),
  /** Maquininha/banco (ex.: Stone, Cielo). */
  acquirer: optionalTextSchema(60).optional(),
  /** ID/NSU da transação ou E2E do Pix. */
  transactionId: optionalTextSchema(120).optional(),
  payerName: optionalTextSchema(160).optional(),
  /** CPF/CNPJ do pagador (qualquer máscara); guardado normalizado, devolvido mascarado. */
  payerDocument: optionalTextSchema(18).optional(),
  receiptFileId: idSchema,
  clientRequestId: clientRequestIdSchema,
  confirmDuplicate: z.boolean().optional(),
  /**
   * ENTRADA: este pagamento é a entrada e o restante será pago em parcelas (fora do caixa do evento). Só vale quando o
   * valor NÃO quita o saldo (senão 422). Efeito igual ao de quitar (ver ENTRADA E PARCELAS no cabeçalho).
   */
  downPayment: balancePlanInputSchema.optional(),
});
export type RegisterPaymentRequest = z.infer<typeof registerPaymentRequestSchema>;
export type RegisterPaymentInput = z.input<typeof registerPaymentRequestSchema>;

export const paymentSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  method: paymentMethodSchema,
  amountCents: z.number().int(),
  installments: z.number().int(),
  acquirer: z.string().nullable(),
  transactionId: z.string().nullable(),
  payerName: z.string().nullable(),
  payerDocumentMasked: z.string().nullable(),
  /** /api/v1/files/:id (permissão conferida na rota do arquivo). */
  receiptUrl: z.string(),
  receiptMimeType: z.string(),
  registeredBy: z.object({ id: z.uuid(), displayName: z.string() }),
  duplicateConfirmed: z.boolean(),
  reconciliation: reconciliationStatusSchema,
  reconciledBy: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  reconciledAt: isoDateTimeSchema.nullable(),
  reconciliationNote: z.string().nullable(),
  /** Recusado na aprovação do pagamento: não abate o saldo nem conta como pago (fica no histórico). */
  rejectedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});
export type Payment = z.infer<typeof paymentSchema>;

export const registerPaymentResponseSchema = z.object({
  payment: paymentSchema,
  order: z.object({
    id: z.uuid(),
    number: z.number().int(),
    status: orderStatusSchema,
    totalCents: z.number().int(),
    /** Soma dos pagamentos não recusados. */
    paidCents: z.number().int(),
    /** true quando este pagamento quitou o saldo (ou foi a ENTRADA): o pedido foi para PAYMENT_REVIEW (aprovação). */
    sentToReview: z.boolean(),
    /** true quando este pagamento foi registrado como ENTRADA (restante parcelado). */
    downPayment: z.boolean(),
  }),
  /** true quando é a resposta repetida de um clientRequestId já processado. */
  replayed: z.boolean(),
});
export type RegisterPaymentResponse = z.infer<typeof registerPaymentResponseSchema>;

export const PAYMENT_DUPLICATE_REASONS = ['TRANSACTION_ID', 'RECEIPT', 'AMOUNT_AND_TIME'] as const;
export const paymentDuplicateReasonSchema = z.enum(PAYMENT_DUPLICATE_REASONS);
export type PaymentDuplicateReason = z.infer<typeof paymentDuplicateReasonSchema>;

/** Itens de `meta.matches` do erro PAYMENT_POSSIBLE_DUPLICATE. */
export const paymentDuplicateMatchSchema = z.object({
  paymentId: z.uuid(),
  orderNumber: z.number().int(),
  reason: paymentDuplicateReasonSchema,
  amountCents: z.number().int(),
  method: paymentMethodSchema,
  registeredByDisplayName: z.string(),
  createdAt: isoDateTimeSchema,
});
export type PaymentDuplicateMatch = z.infer<typeof paymentDuplicateMatchSchema>;

export const paymentListItemSchema = paymentSchema.extend({
  order: z.object({
    id: z.uuid(),
    number: z.number().int(),
    status: orderStatusSchema,
    customerName: z.string(),
    sellerDisplayName: z.string().nullable(),
    totalCents: z.number().int(),
  }),
});
export type PaymentListItem = z.infer<typeof paymentListItemSchema>;

export const listPaymentsQuerySchema = pageQuerySchema.extend({
  reconciliation: reconciliationStatusSchema.optional(),
  method: paymentMethodSchema.optional(),
  /** Recebimento conta no dia do pagamento. */
  period: reportPeriodSchema.default('ALL'),
  /** Nome do cliente, número do pedido ou ID da transação. */
  search: searchTermSchema,
});
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type ListPaymentsInput = z.input<typeof listPaymentsQuerySchema>;

export const paymentListResponseSchema = paginatedSchema(paymentListItemSchema).extend({
  totals: z.object({
    amountCents: z.number().int(),
    registeredCount: z.number().int(),
    checkedCount: z.number().int(),
    divergentCount: z.number().int(),
    /** Vendas com ENTRADA já confirmadas (PAID/CONTRACT_SIGNED): saldo ainda a receber das parcelas (sem filtros). */
    balanceReceivableCents: z.number().int(),
    balanceReceivableOrders: z.number().int(),
  }),
});
export type PaymentListResponse = z.infer<typeof paymentListResponseSchema>;

export const reconcilePaymentRequestSchema = z
  .object({
    status: z.enum(['CHECKED', 'DIVERGENT']),
    note: optionalTextSchema(300).optional(),
  })
  .refine((data) => data.status !== 'DIVERGENT' || (data.note != null && data.note.length >= 3), {
    path: ['note'],
    error: 'Explique a divergência',
  });
export type ReconcilePaymentRequest = z.infer<typeof reconcilePaymentRequestSchema>;
