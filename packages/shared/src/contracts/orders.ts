import { z } from 'zod';
import { documentSchema } from '../document.js';
import {
  orderChannelSchema,
  orderStatusSchema,
  paymentConditionSchema,
  reportPeriodSchema,
  ticketTierSchema,
} from '../enums.js';
import {
  emailSchema,
  idSchema,
  isoDateTimeSchema,
  optionalTextSchema,
  personNameSchema,
  phoneInputSchema,
  positiveCentsSchema,
  reasonSchema,
} from '../fields.js';
import { pageQuerySchema, paginatedSchema } from '../pagination.js';
import { cancellationRequestSchema, discountRequestSchema, paymentApprovalSchema } from './approvals.js';
import { createCustomerAddressSchema, optionalCnpjSchema } from './customers.js';
import { balancePlanInputSchema, paymentSchema } from './payments.js';
import { productRefSchema } from './products.js';

/**
 * PEDIDOS E TAG (F8) — telas Pedido.dc.html, Fechado.dc.html, Caixa.dc.html (fila e venda sem credenciamento).
 *
 *   POST  /orders                     SALES (SELLER|LEADER|ADMIN) ou CASHIER_DESK com direct=true
 *                                     CreateOrderRequest → 201 OrderDetail           SSE: pedido:atualizado
 *   GET   /orders                     CLIENT_DESK → OrderListResponse   (SELLER: só os seus · LEADER: time + seus ·
 *                                     CASHIER e ADMIN: todos; scope CASHIER_QUEUE = fila do caixa)
 *   GET   /orders/:id                 CLIENT_DESK (mesmo escopo) → OrderDetail
 *   PUT   /orders/:id/items           dono, LEADER do time, ADMIN · pedido OPEN → OrderDetail (zera desconto aprovado)
 *   POST  /orders/:id/close           SALES (dono, LEADER do time, ADMIN) → OrderDetail
 *                                     aplica a TAG = quem fecha; gera o link do formulário; SSE pedido:atualizado
 *   POST  /orders/:id/discard         dono ou ADMIN · pedido OPEN → OrderDetail (CANCELED; nada foi vendido)
 *   PATCH /orders/:id/seller          ADMIN ChangeOrderSellerRequest → OrderDetail (troca de tag com motivo; auditoria
 *                                     order.seller_changed com antes/depois; null = venda sem credenciamento)
 *   POST  /orders/:id/contract-signed ADMIN → OrderDetail (PAID → CONTRACT_SIGNED; Autentique fica para a fase 3)
 *   POST  /orders/:id/down-payment    quem pode registrar pagamento no pedido (canConfirmDownPayment) · pedido CLOSED/
 *                                     FORM_FILLED com pagamentos que não quitam → ConfirmDownPaymentRequest → OrderDetail.
 *                                     Confirma que o já pago é a ENTRADA e o restante será parcelado (payments.ts, ENTRADA
 *                                     E PARCELAS). Auditoria order.down_payment_confirmed.
 *   (pedido quitado fica PAYMENT_REVIEW até o líder/admin aprovar o pagamento: approvals.ts; aprovar/recusar também
 *    pode ser feito da tela do pedido, com permissions.canDecidePayment e paymentApproval.id)
 *   PUT   /orders/:id/partner         dono, LEADER do time, ADMIN · pedido OPEN/CLOSED/FORM_FILLED e sem pagamento
 *                                     SetOrderPartnerRequest → OrderDetail. Marca/desmarca o SÓCIO (+30%,
 *                                     PARTNER_SURCHARGE_BPS); recalcula partnerSurchargeCents e totalCents
 *                                     (orderTotalCents de shared). Desmarcar apaga os dados do sócio que o cliente
 *                                     enviou. Pedido com pagamento ou PAID+ → ORDER_INVALID_STATE (o valor já foi
 *                                     cobrado). Auditoria order.partner_changed (antes/depois, sem CPF);
 *                                     SSE pedido:atualizado. O cliente também marca no formulário (order-form.ts):
 *                                     os dois lados ficam sincronizados no mesmo campo.
 *   PUT   /orders/:id/second-seat     dono, LEADER do time, ADMIN · mesmas regras do sócio · só pedido com produto
 *                                     secondSeatEnabled (Academia Empresarial) → SetOrderSecondSeatRequest (+50%,
 *                                     SECOND_SEAT_SURCHARGE_BPS); auditoria order.second_seat_changed
 *   PUT   /orders/:id/prices          ADMIN · pedido OPEN/CLOSED/FORM_FILLED · UpdateOrderPricesRequest → OrderDetail
 *                                     valores negociados por item (marca item.negotiated); recalcula subtotal, acréscimos
 *                                     e total mantendo o desconto; total não pode ficar abaixo do já pago; auditoria
 *                                     order.prices_changed (antes/depois, motivo)
 *   POST  /orders (manual=true)       ADMIN · venda manual: nasce CLOSED com a tag escolhida (sellerId; null = sem tag),
 *                                     valores negociados por item (unitPriceCents), sócio e segunda cadeira; participante
 *                                     existente ou cadastro completo na hora (newCustomer com todos os dados: cria a pessoa
 *                                     e o ingresso no evento). Respeita o bloqueio de segundo vendedor e as vagas.
 *   GET   /orders                     devolve também productTotals (quantidade e valor por produto no filtro) e totalCents
 *   POST  /orders/:id/form-link/renew CLIENT_DESK (mesmo escopo de GET /orders/:id) · pedido CLOSED/FORM_FILLED/PAID
 *                                     → OrderDetail. Renova a validade do link do formulário: formExpiresAt = agora +
 *                                     7 dias (o link em si não muda). Só quando o formulário ainda tem o que receber
 *                                     (não enviado, ou sócio sem dados). Senão → ORDER_INVALID_STATE. Auditoria
 *                                     order.form_link_renewed; SSE pedido:atualizado.
 *   (pagamentos: contracts/payments.ts · desconto e cancelamento: contracts/approvals.ts · formulário: order-form.ts)
 *
 * BLOQUEIO DE SEGUNDO VENDEDOR (ao FECHAR, em transação com pg_advisory_xact_lock(hash do customerId)):
 *   se existe outro pedido CLOSED/FORM_FILLED/PAID/CONTRACT_SIGNED do MESMO participante, com o MESMO produto e com
 *   OUTRO vendedor (inclusive venda sem credenciamento), recusa com PRODUCT_ALREADY_CLAIMED e
 *   meta { sellerName, closedAt, orderNumber } → "Já atribuído a Pedro L. às 14h31".
 * Preço: sempre do cardápio no momento (CASH = cashPriceCents; INSTALLMENTS = installmentPriceCents). O vendedor nunca
 * envia preço. Produto indisponível (inativo, vencido, sem vagas) → PRODUCT_UNAVAILABLE.
 * Venda sem credenciamento: CASHIER cria com direct=true → nasce CLOSED, channel CASHIER, sem tag; pode usar um
 * participante existente (customerId) ou cadastrar na hora (newCustomer; documento existente reaproveita o cadastro).
 * Status = estágio mais avançado; pago antes do formulário fica PAID com formFilledAt nulo.
 */

export const orderItemInputSchema = z.object({
  productId: idSchema,
  condition: paymentConditionSchema,
  unitPriceCents: positiveCentsSchema.optional(),
});
export type OrderItemInput = z.infer<typeof orderItemInputSchema>;

const orderItemsInputSchema = z.array(orderItemInputSchema).min(1, 'Escolha ao menos um produto').max(10, 'Produtos demais');

/** Participante cadastrado na hora (venda sem credenciamento de quem não está na base). */
export const newCustomerInputSchema = z.object({
  name: personNameSchema,
  document: documentSchema,
  phone: phoneInputSchema.nullable().optional(),
  email: emailSchema.nullable().optional(),
  company: optionalTextSchema(160).optional(),
  jobTitle: optionalTextSchema(120).optional(),
  revenueRange: optionalTextSchema(80).optional(),
  employeeCount: optionalTextSchema(40).optional(),
  companyDocument: optionalCnpjSchema.optional(),
  address: createCustomerAddressSchema.nullable().optional(),
  tier: ticketTierSchema.nullable().optional(),
});
export type NewCustomerInput = z.infer<typeof newCustomerInputSchema>;

export const createOrderRequestSchema = z
  .object({
    customerId: idSchema.optional(),
    newCustomer: newCustomerInputSchema.optional(),
    items: orderItemsInputSchema,
    /** Venda sem credenciamento (caixa): nasce fechada, sem tag. Obrigatório para quem é só CASHIER. */
    direct: z.boolean().default(false),
    manual: z.boolean().default(false),
    sellerId: idSchema.nullable().optional(),
    includesPartner: z.boolean().default(false),
    includesSecondSeat: z.boolean().default(false),
  })
  .refine((data) => (data.customerId === undefined) !== (data.newCustomer === undefined), {
    path: ['customerId'],
    error: 'Escolha o participante ou cadastre um novo',
  })
  .refine((data) => data.newCustomer === undefined || data.direct || data.manual, {
    path: ['newCustomer'],
    error: 'Cadastro na hora só na venda sem credenciamento ou na venda manual',
  })
  .refine((data) => !(data.direct && data.manual), {
    path: ['manual'],
    error: 'Escolha venda sem credenciamento ou venda manual',
  })
  .refine((data) => data.manual || (data.sellerId === undefined && !data.includesPartner && !data.includesSecondSeat), {
    path: ['manual'],
    error: 'Tag, sócio e segunda cadeira na criação só na venda manual',
  });
export type CreateOrderRequest = z.infer<typeof createOrderRequestSchema>;
export type CreateOrderInput = z.input<typeof createOrderRequestSchema>;

export const updateOrderItemsRequestSchema = z.object({ items: orderItemsInputSchema });
export type UpdateOrderItemsRequest = z.infer<typeof updateOrderItemsRequestSchema>;

export const updateOrderPricesRequestSchema = z.object({
  items: z
    .array(z.object({ id: idSchema, unitPriceCents: positiveCentsSchema }))
    .min(1, 'Informe os valores')
    .max(10, 'Itens demais'),
  reason: reasonSchema(300),
});
export type UpdateOrderPricesRequest = z.infer<typeof updateOrderPricesRequestSchema>;

export const changeOrderSellerRequestSchema = z.object({
  /** null = venda sem credenciamento (sem tag). */
  sellerId: idSchema.nullable(),
  reason: reasonSchema(300),
});
export type ChangeOrderSellerRequest = z.infer<typeof changeOrderSellerRequestSchema>;

const personRefSchema = z.object({ id: z.uuid(), displayName: z.string() });

export const orderItemSchema = z.object({
  id: z.uuid(),
  product: productRefSchema,
  condition: paymentConditionSchema,
  unitPriceCents: z.number().int(),
  negotiated: z.boolean(),
});
export type OrderItem = z.infer<typeof orderItemSchema>;

export const orderCustomerSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  firstName: z.string(),
  company: z.string().nullable(),
  category: z.string().nullable(),
  tier: ticketTierSchema.nullable(),
  phone: z.string().nullable(),
});

/** Ações que a pessoa logada pode fazer agora (calculado no servidor; a PWA só mostra/esconde botões). */
export const orderPermissionsSchema = z.object({
  canEditItems: z.boolean(),
  canRequestDiscount: z.boolean(),
  canClose: z.boolean(),
  canDiscard: z.boolean(),
  canRegisterPayment: z.boolean(),
  canRequestCancellation: z.boolean(),
  canChangeSeller: z.boolean(),
  canMarkContractSigned: z.boolean(),
  /** Marcar/desmarcar o sócio (PUT /orders/:id/partner). */
  canEditPartner: z.boolean(),
  canEditSecondSeat: z.boolean(),
  canEditPrices: z.boolean(),
  /** Renovar a validade do link do formulário (POST /orders/:id/form-link/renew). */
  canRenewFormLink: z.boolean(),
  /** Cancelar sem aprovação (ADMIN; LEADER nos pedidos que gere): o pedido de cancelamento já nasce aprovado. */
  canCancelDirectly: z.boolean(),
  /** Confirmar o que já foi pago como ENTRADA (POST /orders/:id/down-payment). */
  canConfirmDownPayment: z.boolean(),
  /** Aprovar/recusar o pagamento (pedido PAYMENT_REVIEW; ADMIN ou LEADER do vendedor; nunca o próprio vendedor). */
  canDecidePayment: z.boolean(),
});
export type OrderPermissions = z.infer<typeof orderPermissionsSchema>;

export const orderListItemSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  status: orderStatusSchema,
  channel: orderChannelSchema,
  customer: orderCustomerSchema,
  /** Tag (null = venda sem credenciamento ou ainda não fechado). */
  seller: personRefSchema.nullable(),
  /** "Vanguard parcelado". */
  itemsLabel: z.string(),
  products: z.array(productRefSchema),
  totalCents: z.number().int(),
  paidCents: z.number().int(),
  createdAt: isoDateTimeSchema,
  closedAt: isoDateTimeSchema.nullable(),
  formFilledAt: isoDateTimeSchema.nullable(),
  paidAt: isoDateTimeSchema.nullable(),
  /** Contrato com sócio (+30%). */
  includesPartner: z.boolean(),
  includesSecondSeat: z.boolean(),
});
export type OrderListItem = z.infer<typeof orderListItemSchema>;

/** Sócio do contrato (dados enviados pelo cliente no formulário; o CPF sai mascarado). */
export const orderPartnerSchema = z.object({
  fullName: z.string(),
  documentMasked: z.string(),
  jobTitle: z.string(),
  email: z.string(),
  phone: z.string(),
  /** Participante do evento com o mesmo CPF, quando existe (crachá e ficha próprios). */
  customerId: z.uuid().nullable(),
});
export type OrderPartner = z.infer<typeof orderPartnerSchema>;

export const setOrderPartnerRequestSchema = z.object({ includesPartner: z.boolean() });
export type SetOrderPartnerRequest = z.infer<typeof setOrderPartnerRequestSchema>;

export const setOrderSecondSeatRequestSchema = z.object({ includesSecondSeat: z.boolean() });
export type SetOrderSecondSeatRequest = z.infer<typeof setOrderSecondSeatRequestSchema>;

export const orderProductTotalSchema = z.object({
  product: productRefSchema,
  count: z.number().int(),
  totalCents: z.number().int(),
  paidCents: z.number().int(),
});
export type OrderProductTotal = z.infer<typeof orderProductTotalSchema>;

export const ORDER_LIST_SCOPES = ['MINE', 'CASHIER_QUEUE', 'ALL'] as const;
export const orderListScopeSchema = z.enum(ORDER_LIST_SCOPES);
export type OrderListScope = z.infer<typeof orderListScopeSchema>;

export const listOrdersQuerySchema = pageQuerySchema.extend({
  /** MINE = tag minha ou criados por mim · CASHIER_QUEUE = CLOSED/FORM_FILLED (mais antigos primeiro) · ALL = escopo do perfil. */
  scope: orderListScopeSchema.default('MINE'),
  status: orderStatusSchema.optional(),
  /** Nome do cliente, CPF completo ou número do pedido. */
  q: z
    .string()
    .trim()
    .max(80)
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
  customerId: idSchema.optional(),
  sellerId: idSchema.optional(),
  /** Venda conta no dia do fechamento (closed_at). */
  period: reportPeriodSchema.default('ALL'),
});
export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;
export type ListOrdersInput = z.input<typeof listOrdersQuerySchema>;

export const orderListResponseSchema = paginatedSchema(orderListItemSchema).extend({
  /** Fila do caixa: "11 pedidos" e valor somado. */
  queueCount: z.number().int(),
  queueCents: z.number().int(),
  productTotals: z.array(orderProductTotalSchema),
  totalCents: z.number().int(),
});
export type OrderListResponse = z.infer<typeof orderListResponseSchema>;

/** Plano do saldo de uma venda com entrada. */
export const balancePlanSchema = z.object({
  /** Quanto tinha sido pago quando a entrada foi confirmada. */
  downPaymentCents: z.number().int(),
  balanceInstallments: z.number().int(),
  balanceNote: z.string().nullable(),
  confirmedAt: isoDateTimeSchema,
});
export type BalancePlan = z.infer<typeof balancePlanSchema>;

export const confirmDownPaymentRequestSchema = balancePlanInputSchema;
export type ConfirmDownPaymentRequest = z.infer<typeof confirmDownPaymentRequestSchema>;

export const orderDetailSchema = orderListItemSchema.extend({
  eventId: z.uuid(),
  ticketId: z.uuid().nullable(),
  createdBy: personRefSchema,
  items: z.array(orderItemSchema),
  subtotalCents: z.number().int(),
  /** Acréscimo do sócio (0 sem sócio). total = (subtotal + acréscimo) − desconto. */
  partnerSurchargeCents: z.number().int(),
  secondSeatSurchargeCents: z.number().int(),
  secondSeatAvailable: z.boolean(),
  /** Dados do sócio enviados no formulário (null se ainda não enviou ou se não há sócio). */
  partner: orderPartnerSchema.nullable(),
  discountBps: z.number().int(),
  discountApprovedBy: personRefSchema.nullable(),
  refundedCents: z.number().int(),
  /** Saldo a receber = total − estornos − pago (pagamentos recusados não contam). */
  balanceCents: z.number().int(),
  contractSignedAt: isoDateTimeSchema.nullable(),
  canceledAt: isoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
  /** Link do formulário de fechamento (`${APP_URL}/formulario#<token>`), re-derivável; null antes de fechar. */
  formUrl: z.string().nullable(),
  /** Validade do link do formulário (7 dias a partir do fechamento ou da última renovação; null antes de fechar). */
  formExpiresAt: isoDateTimeSchema.nullable(),
  /** O formulário ainda tem o que receber: não enviado, ou pedido com sócio sem os dados do sócio. */
  formPending: z.boolean(),
  payments: z.array(paymentSchema),
  discountRequests: z.array(discountRequestSchema),
  cancellationRequests: z.array(cancellationRequestSchema),
  /** Aprovação de pagamento mais recente (pendente ou a última decidida); null se nunca quitou. */
  paymentApproval: paymentApprovalSchema.nullable(),
  /** Venda com ENTRADA e saldo parcelado (null se não é). Saldo a receber = balanceCents. */
  balancePlan: balancePlanSchema.nullable(),
  permissions: orderPermissionsSchema,
});
export type OrderDetail = z.infer<typeof orderDetailSchema>;
