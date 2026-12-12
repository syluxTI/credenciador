import { z } from 'zod';
import {
  documentTypeSchema,
  ticketOriginSchema,
  ticketSourceSchema,
  ticketStatusSchema,
  ticketTierSchema,
  validationMethodSchema,
} from '../enums.js';
import { dateOnlySchema, idSchema, isoDateTimeSchema, queryBooleanSchema, searchTermSchema } from '../fields.js';
import { pageQuerySchema, paginatedSchema, sortDirectionSchema } from '../pagination.js';
import { QR_PAYLOAD_MAX_LENGTH } from '../qr.js';
import { validationListItemSchema } from './validations.js';

/**
 * INGRESSOS E MOTOR DE CHECK-IN (F4) — telas Scanner.dc.html e CheckinOk.dc.html.
 *
 *   POST /tickets/validate       CHECKIN (CREDENTIALER|ADMIN) → ValidateTicketResponse
 *                                SSE: checkin:novo (aprovado) · ocorrências INVALID_QR / ALREADY_USED_TODAY gravadas
 *   GET  /tickets                ADMIN → Paginated<TicketListItem>
 *   GET  /tickets/:id            ADMIN → TicketDetail
 *   POST /tickets/:id/revoke     ADMIN → TicketDetail   (PENDING → REVOKED)
 *   POST /tickets/:id/restore    ADMIN → TicketDetail   (REVOKED → PENDING)
 *   POST /tickets/:id/reissue    ADMIN → TicketDetail   (novo QR nativo; o anterior deixa de valer)
 *
 * Check-in POR DIA: o motor de docs/04 §8.5 continua (transação, lock da linha, idempotência por requestId,
 * auditoria), trocando "uma aprovação por ingresso" por "uma aprovação por ingresso por dia do evento"
 * (event_day = hoje no fuso do evento; índice único parcial no banco). O primeiro check-in marca o ingresso VALIDATED
 * (validated_at = primeiro); nos dias seguintes o ingresso continua VALIDATED e ganha nova linha APPROVED.
 * O QR do crachá é o código do ingresso da Eduzz (external_ticket_id, caminho de QR externo); o QR nativo CRD1 segue
 * aceito. Participante "ativo" = tem APPROVED no event_day de hoje.
 */

// ════════════════════════════════════════════════════════════════════════════
// Motor de validação
// ════════════════════════════════════════════════════════════════════════════

/**
 * `requestId` é um UUID gerado pelo aparelho A CADA leitura/confirmação. Reenviar a mesma requisição
 * (falha de rede) com o mesmo `requestId` devolve o mesmo resultado — nunca "já utilizado" por engano.
 */
const requestIdSchema = z.uuid({ error: 'requestId inválido' });
// Regras do requestId (docs/04 §6): nasce a cada LEITURA (ou confirmação) e é REUTILIZADO nas repetições
// daquela mesma leitura (timeout/rede). Reusado para OUTRO ingresso → 409 REQUEST_ID_REUSED.

/** Contexto do aparelho gravado em cada tentativa (relatórios por ponto de entrada). */
const checkinContextSchema = {
  /** Ponto de entrada escolhido no aparelho ("Portão A"); lembrado localmente. */
  entryPoint: z.string().trim().max(60).optional(),
  /** Descrição do aparelho; se omitida a API deriva do user-agent. */
  device: z.string().trim().max(120).optional(),
};

export const validateByQrSchema = z.object({
  method: z.literal('QR'),
  /** Conteúdo bruto lido do QR Code (nativo "CRD1:…" ou externo). */
  payload: z.string().min(1, 'QR Code vazio').max(QR_PAYLOAD_MAX_LENGTH, 'QR Code ilegível'),
  /** Só para QR externo: true depois que o operador conferiu o documento do titular. */
  confirm: z.boolean().optional(),
  requestId: requestIdSchema,
  eventId: idSchema.optional(),
  ...checkinContextSchema,
});

export const validateByCodeSchema = z.object({
  method: z.literal('CODE'),
  /** Código curto digitado (XXXXX-XXXXX); tolera minúsculas, espaços e hífens. */
  code: z.string().trim().min(1, 'Digite o código do ingresso').max(32, 'Código inválido'),
  requestId: requestIdSchema,
  eventId: idSchema.optional(),
  ...checkinContextSchema,
});

export const validateManuallySchema = z.object({
  method: z.literal('MANUAL'),
  /** Ingresso escolhido na busca de clientes. */
  ticketId: idSchema,
  requestId: requestIdSchema,
  eventId: idSchema.optional(),
  ...checkinContextSchema,
});

export const validateTicketRequestSchema = z.discriminatedUnion('method', [
  validateByQrSchema,
  validateByCodeSchema,
  validateManuallySchema,
]);
export type ValidateTicketRequest = z.infer<typeof validateTicketRequestSchema>;

/** Dados do ingresso/titular mostrados ao operador na tela de resultado. */
export const validatedTicketSchema = z.object({
  id: z.uuid(),
  customerId: z.uuid(),
  holderName: z.string(),
  documentMasked: z.string(),
  documentType: documentTypeSchema,
  category: z.string().nullable(),
  tier: ticketTierSchema.nullable(),
  origin: ticketOriginSchema,
  /** "VIP · Monteiro Engenharia" na tela de check-in feito. */
  company: z.string().nullable(),
  status: ticketStatusSchema,
  source: ticketSourceSchema,
  eventName: z.string(),
});
export type ValidatedTicket = z.infer<typeof validatedTicketSchema>;

/**
 * NOT_FOUND      — QR nativo/código/ingresso inexistente (ou credencial reemitida): vermelho.
 * NOT_AUTHORIZED — ingresso existe mas está sem autorização (REVOKED): vermelho.
 * WRONG_EVENT    — ingresso de outro evento: vermelho.
 * MALFORMED      — conteúdo com prefixo nativo corrompido: vermelho.
 * UNRECOGNIZED   — QR EXTERNO (não começa com CRD1:) sem correspondência com código importado:
 *                  tela NEUTRA "QR não reconhecido" com ação principal "Buscar cliente" — não é sinal de fraude.
 */
export const INVALID_REASONS = ['NOT_FOUND', 'NOT_AUTHORIZED', 'WRONG_EVENT', 'MALFORMED', 'UNRECOGNIZED'] as const;
export const invalidReasonSchema = z.enum(INVALID_REASONS);
export type InvalidReason = z.infer<typeof invalidReasonSchema>;

export const INVALID_REASON_MESSAGES: Record<InvalidReason, string> = {
  NOT_FOUND: 'Ingresso não encontrado. Confira o código ou busque o cliente pelo nome ou documento.',
  NOT_AUTHORIZED: 'Este ingresso não possui autorização para o evento. Oriente o cliente a procurar a organização.',
  WRONG_EVENT: 'Este ingresso pertence a outro evento.',
  MALFORMED: 'Não foi possível ler este código. Tente novamente ou busque o cliente pelo nome ou documento.',
  UNRECOGNIZED: 'QR não encontrado na base do evento. Busque o participante pelo nome ou CPF.',
};

/** CHECK-IN FEITO — registrado agora (ou repetição idempotente da mesma leitura). O participante fica ativo no dia. */
export const validOutcomeSchema = z.object({
  outcome: z.literal('VALID'),
  ticket: validatedTicketSchema,
  /** Dia do evento do check-in ("AAAA-MM-DD"). */
  eventDay: dateOnlySchema,
  validatedAt: isoDateTimeSchema,
  validatedByName: z.string(),
  method: validationMethodSchema,
  /** true quando é a resposta repetida de uma requisição já processada (mesmo requestId). */
  replayed: z.boolean(),
});

/** JÁ FEZ CHECK-IN HOJE — mostra o check-in aprovado do dia; não há segundo no mesmo dia. */
export const alreadyUsedOutcomeSchema = z.object({
  outcome: z.literal('ALREADY_USED'),
  ticket: validatedTicketSchema,
  eventDay: dateOnlySchema,
  firstValidatedAt: isoDateTimeSchema,
  firstValidatedByName: z.string(),
  firstValidationMethod: validationMethodSchema,
  /** A primeira validação foi feita por quem está consultando agora? */
  validatedByYou: z.boolean(),
  /** Segundos desde a primeira validação (calculado no servidor; a tela mostra "Validado por você há N s"). */
  secondsSinceFirstValidation: z.number().int(),
});

/** INGRESSO INVÁLIDO — não encontrado, sem autorização, de outro evento ou ilegível. */
export const invalidOutcomeSchema = z.object({
  outcome: z.literal('INVALID'),
  reason: invalidReasonSchema,
  message: z.string(),
  /** Preenchido apenas quando o ingresso existe mas não está autorizado. */
  ticket: validatedTicketSchema.nullable(),
});

/** QR externo localizado: o operador confere o documento e reenvia com `confirm: true`. Nada foi alterado. */
export const needsConfirmationOutcomeSchema = z.object({
  outcome: z.literal('NEEDS_CONFIRMATION'),
  ticket: validatedTicketSchema,
  source: z.literal('EXTERNAL_QR'),
});

export const validateTicketResponseSchema = z.discriminatedUnion('outcome', [
  validOutcomeSchema,
  alreadyUsedOutcomeSchema,
  invalidOutcomeSchema,
  needsConfirmationOutcomeSchema,
]);
export type ValidateTicketResponse = z.infer<typeof validateTicketResponseSchema>;
export type ValidationResultOutcome = ValidateTicketResponse['outcome'];

// ════════════════════════════════════════════════════════════════════════════
// Administração
// ════════════════════════════════════════════════════════════════════════════

export const ticketListItemSchema = z.object({
  id: z.uuid(),
  status: ticketStatusSchema,
  source: ticketSourceSchema,
  category: z.string().nullable(),
  origin: ticketOriginSchema,
  customer: z.object({
    id: z.uuid(),
    name: z.string(),
    documentMasked: z.string(),
    documentType: documentTypeSchema,
  }),
  externalOrderId: z.string().nullable(),
  externalTicketId: z.string().nullable(),
  /** Ingresso digital (QR nativo) já emitido? */
  digitalIssuedAt: isoDateTimeSchema.nullable(),
  /** Primeiro check-in (qualquer dia). */
  validatedAt: isoDateTimeSchema.nullable(),
  /** Dias com check-in aprovado ("AAAA-MM-DD"). */
  checkinDays: z.array(dateOnlySchema),
  validatedByName: z.string().nullable(),
  createdAt: isoDateTimeSchema,
});
export type TicketListItem = z.infer<typeof ticketListItemSchema>;

export const listTicketsQuerySchema = pageQuerySchema.extend({
  /** Nome, CPF/CNPJ, nº do pedido ou identificador externo do ingresso. */
  search: searchTermSchema,
  status: ticketStatusSchema.optional(),
  source: ticketSourceSchema.optional(),
  categoryId: idSchema.optional(),
  /** true = só com ingresso digital emitido; false = só sem. */
  digital: queryBooleanSchema.optional(),
  importId: idSchema.optional(),
  eventId: idSchema.optional(),
  sort: z.enum(['createdAt', 'validatedAt', 'customerName']).default('createdAt'),
  direction: sortDirectionSchema.default('desc'),
});
export type ListTicketsQuery = z.infer<typeof listTicketsQuerySchema>;
export type ListTicketsInput = z.input<typeof listTicketsQuerySchema>;

export const ticketListResponseSchema = paginatedSchema(ticketListItemSchema);
export type TicketListResponse = z.infer<typeof ticketListResponseSchema>;

export const ticketDetailSchema = ticketListItemSchema.extend({
  event: z.object({ id: z.uuid(), name: z.string() }),
  importId: z.uuid().nullable(),
  /** Quantas vezes o QR foi reemitido. */
  tokenVersion: z.number().int(),
  revokedAt: isoDateTimeSchema.nullable(),
  revokedReason: z.string().nullable(),
  updatedAt: isoDateTimeSchema,
  /** Todas as tentativas de credenciamento deste ingresso (mais recentes primeiro). */
  validations: z.array(validationListItemSchema),
});
export type TicketDetail = z.infer<typeof ticketDetailSchema>;

export const revokeTicketRequestSchema = z.object({
  reason: z
    .string({ error: 'Informe o motivo' })
    .trim()
    .min(3, 'Informe o motivo')
    .max(300, 'Motivo muito longo'),
});
export type RevokeTicketRequest = z.infer<typeof revokeTicketRequestSchema>;
