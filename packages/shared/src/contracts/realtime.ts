import { z } from 'zod';
import { approvalKindSchema, orderStatusSchema, ticketTierSchema } from '../enums.js';
import { dateOnlySchema, isoDateTimeSchema } from '../fields.js';
import { noticeItemSchema } from './notices.js';
import { printJobSchema } from './badge-labels.js';

/**
 * TEMPO REAL — Server-Sent Events autenticado pela sessão (cookie), barramento em memória (1 réplica).
 *
 *   GET /stream    ALL_STAFF → text/event-stream
 *                  cada mensagem: `event: <nome>\ndata: <JSON do payload>\n\n`; comentário `: ping` a cada 25 s;
 *                  `retry: 5000`. Sem Last-Event-ID/replay: ao reconectar a PWA invalida as consultas abertas.
 *                  Proxy (Caddy/Vite) sem buffer para /api/v1/stream. Cabeçalhos: Cache-Control no-cache,
 *                  X-Accel-Buffering no. Sessão revogada/expirada encerra o stream.
 *
 * Destinatários (filtrados no servidor):
 *   checkin:novo        CLIENT_DESK + CHECKIN (lista de ativos, presentes x esperados, painel)
 *   pedido:atualizado   vendedor da tag e quem criou, líder do vendedor, CASHIER, ADMIN
 *   venda:paga          todos (faixa "Lucas T. vendeu um Vanguard", meta, ranking, telão) · na APROVAÇÃO do pagamento
 *   meta:atualizada     todos
 *   meta:marco          todos (alerta e telão em comemoração)
 *   aviso:novo          destinatários do aviso (targetUserIds ou audienceRoles)
 *   aprovacao:nova      líder de quem pediu (no PAYMENT: líder do vendedor) + ADMIN
 *   aprovacao:decidida  quem pediu
 *   sessao:encerrada    a própria pessoa (bloqueio/desativação): a PWA limpa a sessão e volta ao login
 *   etiqueta:fila       CHECKIN (impressão remota: cada computador de impressão filtra pelo stationId; null = qualquer)
 *   etiqueta:status     quem pediu a impressão (fila → imprimindo → impressa/falhou)
 *   evento:resetado     todos (reset para o evento real: a PWA invalida todas as consultas)
 * Todo aviso:novo também dispara Web Push (contracts/push.ts) para quem está com o app fechado.
 */

export const SSE_EVENTS = [
  'checkin:novo',
  'pedido:atualizado',
  'venda:paga',
  'meta:atualizada',
  'meta:marco',
  'aviso:novo',
  'aprovacao:nova',
  'aprovacao:decidida',
  'sessao:encerrada',
  'etiqueta:fila',
  'etiqueta:status',
  'evento:resetado',
] as const;
export const sseEventNameSchema = z.enum(SSE_EVENTS);
export type SseEventName = z.infer<typeof sseEventNameSchema>;

export const checkinNewPayloadSchema = z.object({
  eventDay: dateOnlySchema,
  ticketId: z.uuid(),
  customerId: z.uuid(),
  name: z.string(),
  category: z.string().nullable(),
  tier: ticketTierSchema.nullable(),
  at: isoDateTimeSchema,
  /** Presentes hoje depois deste check-in. */
  presentToday: z.number().int(),
});

export const orderUpdatedPayloadSchema = z.object({
  orderId: z.uuid(),
  number: z.number().int(),
  status: orderStatusSchema,
  sellerId: z.uuid().nullable(),
  customerId: z.uuid(),
  customerName: z.string(),
  totalCents: z.number().int(),
  updatedAt: isoDateTimeSchema,
});

export const salePaidPayloadSchema = z.object({
  orderId: z.uuid(),
  number: z.number().int(),
  sellerId: z.uuid().nullable(),
  sellerDisplayName: z.string().nullable(),
  sellerPhotoUrl: z.string().nullable(),
  productLabel: z.string(),
  totalCents: z.number().int(),
  paidAt: isoDateTimeSchema,
  /** "Lucas T. vendeu um Vanguard" ou "Nova venda de Vanguard no caixa". */
  text: z.string(),
});

export const goalUpdatedPayloadSchema = z.object({
  paidCents: z.number().int(),
  updatedAt: isoDateTimeSchema,
});

export const milestoneReachedPayloadSchema = z.object({
  milestoneId: z.uuid(),
  amountCents: z.number().int(),
  prize: z.string(),
  reachedAt: isoDateTimeSchema,
  /** "Batemos R$ {valor}! {premio} desbloqueado." (montado com os dados do marco no banco). */
  text: z.string(),
});

export const noticeNewPayloadSchema = z.object({ notice: noticeItemSchema });

export const approvalNewPayloadSchema = z.object({
  kind: approvalKindSchema,
  id: z.uuid(),
  orderId: z.uuid(),
  orderNumber: z.number().int(),
  requestedByDisplayName: z.string(),
  text: z.string(),
});

export const approvalDecidedPayloadSchema = z.object({
  kind: approvalKindSchema,
  id: z.uuid(),
  orderId: z.uuid(),
  approved: z.boolean(),
  text: z.string(),
});

export const sessionEndedPayloadSchema = z.object({
  reason: z.enum(['BLOCKED', 'DEACTIVATED', 'REVOKED']),
});

/** Novo trabalho de impressão remota: só ids (o computador pega a etiqueta no claim). */
export const labelJobQueuedPayloadSchema = z.object({
  jobId: z.uuid(),
  /** Computador escolhido; null = qualquer computador de impressão online. */
  stationId: z.uuid().nullable(),
  /** Nome (grupo) do computador escolhido: as impressoras do mesmo computador também pegam; null = qualquer. */
  stationName: z.string().nullable(),
});

export const eventResetPayloadSchema = z.object({ at: isoDateTimeSchema });

export const labelJobStatusPayloadSchema = z.object({ job: printJobSchema });

/** Payload de cada evento (o mesmo schema valida no servidor ao emitir e na PWA ao receber). */
export const SSE_PAYLOAD_SCHEMAS = {
  'checkin:novo': checkinNewPayloadSchema,
  'pedido:atualizado': orderUpdatedPayloadSchema,
  'venda:paga': salePaidPayloadSchema,
  'meta:atualizada': goalUpdatedPayloadSchema,
  'meta:marco': milestoneReachedPayloadSchema,
  'aviso:novo': noticeNewPayloadSchema,
  'aprovacao:nova': approvalNewPayloadSchema,
  'aprovacao:decidida': approvalDecidedPayloadSchema,
  'sessao:encerrada': sessionEndedPayloadSchema,
  'etiqueta:fila': labelJobQueuedPayloadSchema,
  'etiqueta:status': labelJobStatusPayloadSchema,
  'evento:resetado': eventResetPayloadSchema,
} as const satisfies Record<SseEventName, z.ZodType>;

export type SsePayloads = { [K in SseEventName]: z.infer<(typeof SSE_PAYLOAD_SCHEMAS)[K]> };
export type SseMessage = { [K in SseEventName]: { event: K; data: SsePayloads[K] } }[SseEventName];

/** Intervalo do comentário de keep-alive. */
export const SSE_HEARTBEAT_SECONDS = 25;
