import { z } from 'zod';
import {
  documentTypeSchema,
  negotiationStateSchema,
  orderStatusSchema,
  participantDataSourceSchema,
  ticketOriginSchema,
  ticketTierSchema,
} from '../enums.js';
import { dateOnlySchema, idSchema, isoDateTimeSchema, phoneInputSchema } from '../fields.js';
import { pageQuerySchema, paginatedSchema } from '../pagination.js';
import { QR_PAYLOAD_MAX_LENGTH } from '../qr.js';

/**
 * PARTICIPANTES (visão de VENDAS, F5) — telas Busca.dc.html (Clientes ativos) e Ficha.dc.html.
 * Participante = pessoa (customers) + participação no evento (tickets). Chave da rota = customerId.
 *
 *   GET   /participants                         CLIENT_DESK → ParticipantListResponse
 *                                               (padrão: ativos HOJE; busca por nome, empresa ou CPF; filtro de categoria)
 *   POST  /participants/lookup-qr               CLIENT_DESK → ParticipantDetail  ("Ler crachá": QR Eduzz ou CRD1; não faz check-in)
 *   GET   /participants/:customerId             CLIENT_DESK → ParticipantDetail
 *   PATCH /participants/:customerId/phone       CLIENT_DESK → ParticipantDetail  (corrige WhatsApp; guarda quem/quando;
 *                                               auditoria customer.phone_changed com os 4 últimos dígitos)
 *   POST  /participants/:customerId/reveal-document  CLIENT_DESK → RevealParticipantDocumentResponse
 *                                               (CPF completo por toque explícito; auditoria customer.document_revealed)
 *
 * SSE: a lista escuta checkin:novo (novo ativo) e pedido:atualizado (selo de negociação).
 * Decisão: a ficha mostra telefone e e-mail completos (WhatsApp precisa) e o CPF mascarado com botão "Mostrar CPF"
 * (auditado), preservando a regra "a API nunca devolve o documento completo sem ação auditada".
 * Busca: CPF completo válido → igualdade; ≥ 3 dígitos → prefixo do documento; texto ≥ 2 letras → nome/empresa "contém".
 */

export const PARTICIPANT_SCOPES = ['ACTIVE_TODAY', 'ALL'] as const;
export const participantScopeSchema = z.enum(PARTICIPANT_SCOPES);
export type ParticipantScope = z.infer<typeof participantScopeSchema>;

export const listParticipantsQuerySchema = pageQuerySchema.extend({
  q: z
    .string()
    .trim()
    .max(80, 'Busca muito longa')
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
  scope: participantScopeSchema.default('ACTIVE_TODAY'),
  categoryId: idSchema.optional(),
  negotiation: negotiationStateSchema.optional(),
});
export type ListParticipantsQuery = z.infer<typeof listParticipantsQuerySchema>;
export type ListParticipantsInput = z.input<typeof listParticipantsQuerySchema>;

/** Selo de negociação: "Livre para negociar" / "Fechado com Pedro L." / "Pago · Lucas T.". */
export const negotiationSchema = z.object({
  state: negotiationStateSchema,
  /** Vendedor do pedido mais avançado (null em FREE ou venda sem credenciamento). */
  sellerDisplayName: z.string().nullable(),
  sellerId: z.uuid().nullable(),
  /** Pedido mais avançado (null em FREE). */
  orderId: z.uuid().nullable(),
  orderNumber: z.number().int().nullable(),
});
export type Negotiation = z.infer<typeof negotiationSchema>;

export const participantCategorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  tier: ticketTierSchema.nullable(),
});

export const participantListItemSchema = z.object({
  customerId: z.uuid(),
  ticketId: z.uuid(),
  name: z.string(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  category: participantCategorySchema.nullable(),
  origin: ticketOriginSchema,
  /** Horário do check-in de hoje (null = não está ativo hoje). */
  activeSince: isoDateTimeSchema.nullable(),
  negotiation: negotiationSchema,
});
export type ParticipantListItem = z.infer<typeof participantListItemSchema>;

export const participantListResponseSchema = paginatedSchema(participantListItemSchema).extend({
  /** "1.284 no evento": ativos hoje (independe da busca). */
  activeTodayCount: z.number().int(),
  eventDay: dateOnlySchema,
});
export type ParticipantListResponse = z.infer<typeof participantListResponseSchema>;

export const participantOrderSummarySchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  status: orderStatusSchema,
  sellerDisplayName: z.string().nullable(),
  productNames: z.array(z.string()),
  totalCents: z.number().int(),
  closedAt: isoDateTimeSchema.nullable(),
});
export type ParticipantOrderSummary = z.infer<typeof participantOrderSummarySchema>;

export const participantDetailSchema = z.object({
  customerId: z.uuid(),
  ticketId: z.uuid().nullable(),
  name: z.string(),
  documentMasked: z.string(),
  documentType: documentTypeSchema,
  category: participantCategorySchema.nullable(),
  origin: ticketOriginSchema.nullable(),
  dataSource: participantDataSourceSchema,
  /** Check-in de hoje ("Ativo 14h03"); null = não está ativo hoje. */
  activeSince: isoDateTimeSchema.nullable(),
  /** Dias com check-in aprovado. */
  checkinDays: z.array(dateOnlySchema),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  revenueRange: z.string().nullable(),
  employeeCount: z.string().nullable(),
  /** CNPJ da empresa, formatado. */
  companyDocument: z.string().nullable(),
  email: z.string().nullable(),
  /** WhatsApp atual (só dígitos) e o original da importação. */
  phone: z.string().nullable(),
  phoneOriginal: z.string().nullable(),
  phoneChangedAt: isoDateTimeSchema.nullable(),
  phoneChangedByDisplayName: z.string().nullable(),
  negotiation: negotiationSchema,
  orders: z.array(participantOrderSummarySchema),
});
export type ParticipantDetail = z.infer<typeof participantDetailSchema>;

export const lookupParticipantByQrRequestSchema = z.object({
  payload: z.string().min(1, 'QR Code vazio').max(QR_PAYLOAD_MAX_LENGTH, 'QR Code ilegível'),
});
export type LookupParticipantByQrRequest = z.infer<typeof lookupParticipantByQrRequestSchema>;

export const updateParticipantPhoneRequestSchema = z.object({
  phone: phoneInputSchema.refine((value) => value !== null, { error: 'Informe o WhatsApp com DDD' }),
});
export type UpdateParticipantPhoneRequest = z.infer<typeof updateParticipantPhoneRequestSchema>;

export const revealParticipantDocumentResponseSchema = z.object({
  /** Documento completo formatado (123.456.789-09). */
  document: z.string(),
  documentType: documentTypeSchema,
});
export type RevealParticipantDocumentResponse = z.infer<typeof revealParticipantDocumentResponseSchema>;
