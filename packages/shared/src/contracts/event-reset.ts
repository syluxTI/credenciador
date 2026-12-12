import { z } from 'zod';
import { isoDateTimeSchema } from '../fields.js';

/**
 * RESET PARA O EVENTO REAL (só ADMIN, só ANTES do primeiro dia do evento, no fuso do evento).
 * Apaga o que foi criado depois do "ponto de partida" (`events.reset_baseline_at`) e reverte check-ins/revogações
 * de ingressos antigos. Mantém equipe (usuários, perfis, convites, acessos), configuração, cardápio, categorias,
 * cronograma, marcos (config), modelos de mensagem, base do assistente e auditoria. Pedido anterior ao ponto fica
 * inteiro (com pagamentos, descontos e cancelamentos lançados nele depois); o que não dá para desfazer é contado em old*Kept.
 *
 *   GET /events/current/reset           ADMIN → EventResetPreview   (ponto de partida, prazo e prévia das contagens)
 *   POST /events/current/reset          ADMIN { confirm: 'RESETAR' } → EventResetResult   (auditoria event.reset;
 *                                       409 EVENT_RESET_NOT_ALLOWED depois do início do evento)
 *   PUT /events/current/reset-baseline  ADMIN { confirm: 'MARCAR' }  → EventResetBaseline  (ponto de partida = agora;
 *                                       auditoria event.reset_baseline_set; 409 depois do início do evento
 *                                       ou se "agora" não for depois do ponto atual: o ponto só avança)
 */

export const RESET_CONFIRM_WORD = 'RESETAR';
export const BASELINE_CONFIRM_WORD = 'MARCAR';

const count = z.number().int().nonnegative();

/** Contagens do que o reset apaga (ou apagou) e reverte. */
export const eventResetCountsSchema = z.object({
  orders: count,
  orderItems: count,
  payments: count,
  receiptFiles: count,
  discountRequests: count,
  cancellationRequests: count,
  validations: count,
  incidents: count,
  labelPrints: count,
  printJobs: count,
  whatsappContacts: count,
  notices: count,
  assistantMessages: count,
  contactChanges: count,
  customers: count,
  tickets: count,
  imports: count,
  /** Ingressos antigos que voltam ao estado sem os check-ins apagados. */
  ticketsReverted: count,
  /** Ingressos antigos revogados depois do ponto que voltam a pendente. */
  ticketsUnrevoked: count,
  /** Participantes antigos com e-mail/WhatsApp devolvidos ao valor anterior. */
  customersContactReverted: count,
  milestonesReopened: count,
  /**
   * Registros ANTERIORES ao ponto alterados depois dele que o reset não sabe desfazer e mantém como estão (para conferir):
   * pedidos com pagamento, desconto, cancelamento ou outra mudança; ingressos restaurados, transferidos ou alterados por importação; participantes
   * com o cadastro alterado (e-mail/WhatsApp com histórico voltam ao valor anterior, o resto fica).
   */
  oldOrdersKept: count,
  oldTicketsKept: count,
  oldCustomersKept: count,
});
export type EventResetCounts = z.infer<typeof eventResetCountsSchema>;

export const eventResetPreviewSchema = z.object({
  /** Ponto de partida; nulo = nunca definido (o reset fica indisponível). */
  baselineAt: isoDateTimeSchema.nullable(),
  /** Limite do reset: início do primeiro dia do evento (fuso do evento); nulo = sem dias cadastrados. */
  allowedUntil: isoDateTimeSchema.nullable(),
  /** Pode resetar agora (há ponto de partida e o evento ainda não começou). */
  allowed: z.boolean(),
  /** Quando não permitido, o motivo em pt-BR. */
  reason: z.string().nullable(),
  /** Pode marcar agora como novo ponto de partida (o evento ainda não começou; o ponto só avança). */
  canMarkBaseline: z.boolean(),
  preview: eventResetCountsSchema,
});
export type EventResetPreview = z.infer<typeof eventResetPreviewSchema>;

export const eventResetRequestSchema = z.object({ confirm: z.literal(RESET_CONFIRM_WORD, { error: 'Digite RESETAR para confirmar.' }) });
export type EventResetRequest = z.infer<typeof eventResetRequestSchema>;

export const eventResetResultSchema = z.object({
  baselineAt: isoDateTimeSchema,
  resetAt: isoDateTimeSchema,
  counts: eventResetCountsSchema,
});
export type EventResetResult = z.infer<typeof eventResetResultSchema>;

export const eventResetBaselineRequestSchema = z.object({
  confirm: z.literal(BASELINE_CONFIRM_WORD, { error: 'Digite MARCAR para confirmar.' }),
});
export type EventResetBaselineRequest = z.infer<typeof eventResetBaselineRequestSchema>;

export const eventResetBaselineSchema = z.object({ baselineAt: isoDateTimeSchema });
export type EventResetBaseline = z.infer<typeof eventResetBaselineSchema>;
