import { z } from 'zod';
import { templateSuggestionSchema } from '../enums.js';
import { idSchema, isoDateTimeSchema } from '../fields.js';
import { unknownTemplateVariables } from '../templates.js';

/**
 * WHATSAPP POR MODELO (F6) — tela WhatsApp.dc.html; modelos editados pelo admin em /painel/evento (aba Mensagens).
 *
 *   GET   /message-templates                    CLIENT_DESK → { items: MessageTemplate[] } (?includeInactive só ADMIN)
 *   POST  /message-templates                    ADMIN → 201 MessageTemplate   (auditoria template.created)
 *   PATCH /message-templates/:id                ADMIN → MessageTemplate       (auditoria template.updated)
 *   GET   /participants/:customerId/whatsapp    CLIENT_DESK ?orderId= → WhatsappCompose (prévias já preenchidas)
 *   POST  /whatsapp-contacts                    CLIENT_DESK → 201 { id, createdAt }  (cada toque em "Abrir no WhatsApp")
 *
 * Variáveis (TEMPLATE_VARIABLES): {primeiro_nome} {vendedor} {evento} {produto} {condicao} {valor} {validade} {vagas}
 * {link_formulario} {local_caixa} {numero_pedido}. A API resolve com o participante, o pedido (orderId ou o mais
 * avançado de quem envia) e o evento; {vendedor} = displayName de quem envia. Sugestão (o primeiro da lista):
 * sem pedido → NO_ORDER; OPEN → ORDER_OPEN; CLOSED há > 30 min sem formulário → FORM_REMINDER; CLOSED → ORDER_CLOSED;
 * FORM_FILLED → FORM_FILLED; PAID → PAID; depois do último dia do evento sem compra → POST_EVENT.
 * Modelo travado (isLocked, ex.: os de preço) não pode ter o texto alterado no envio; os demais podem (a PWA monta o
 * link com buildWhatsappUrl). Número = telefone ATUAL do participante; corrigir o número é PATCH /participants/:id/phone.
 * Os 8 modelos iniciais do doc 09 entram pelo bootstrap quando a tabela está vazia (não são dados internos).
 */

const templateBodySchema = z
  .string({ error: 'Escreva a mensagem' })
  .trim()
  .min(5, 'Mensagem muito curta')
  .max(1000, 'Mensagem muito longa')
  .refine((body) => unknownTemplateVariables(body).length === 0, {
    error: 'Há variável desconhecida entre chaves',
  });

export const messageTemplateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  body: z.string(),
  suggestion: templateSuggestionSchema.nullable(),
  isLocked: z.boolean(),
  isActive: z.boolean(),
  sortOrder: z.number().int(),
  updatedAt: isoDateTimeSchema,
});
export type MessageTemplate = z.infer<typeof messageTemplateSchema>;

export const messageTemplateListResponseSchema = z.object({ items: z.array(messageTemplateSchema) });
export type MessageTemplateListResponse = z.infer<typeof messageTemplateListResponseSchema>;

export const createMessageTemplateRequestSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do modelo').max(80, 'Nome muito longo'),
  body: templateBodySchema,
  suggestion: templateSuggestionSchema.nullable().optional(),
  isLocked: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export type CreateMessageTemplateRequest = z.infer<typeof createMessageTemplateRequestSchema>;
export type CreateMessageTemplateInput = z.input<typeof createMessageTemplateRequestSchema>;

export const updateMessageTemplateRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    body: templateBodySchema.optional(),
    suggestion: templateSuggestionSchema.nullable().optional(),
    isLocked: z.boolean().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Nenhuma alteração informada',
  });
export type UpdateMessageTemplateRequest = z.infer<typeof updateMessageTemplateRequestSchema>;

export const whatsappComposeQuerySchema = z.object({ orderId: idSchema.optional() });
export type WhatsappComposeQuery = z.infer<typeof whatsappComposeQuerySchema>;

export const composedTemplateSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  suggestion: templateSuggestionSchema.nullable(),
  /** "Sugerido agora" / rótulo da situação. */
  whenLabel: z.string().nullable(),
  isLocked: z.boolean(),
  isSuggested: z.boolean(),
  /** Texto com as variáveis resolvidas. */
  renderedText: z.string(),
  /** Variáveis que ficaram sem valor (ex.: link_formulario sem pedido fechado). */
  missingVariables: z.array(z.string()),
  /** https://wa.me/55DDDNUMERO?text=... (null se o participante não tem telefone válido). */
  waUrl: z.string().nullable(),
});
export type ComposedTemplate = z.infer<typeof composedTemplateSchema>;

export const whatsappComposeSchema = z.object({
  recipient: z.object({
    customerId: z.uuid(),
    name: z.string(),
    firstName: z.string(),
    /** Só dígitos com DDI; null se não há telefone válido (a tela pede para corrigir). */
    phone: z.string().nullable(),
  }),
  orderId: z.uuid().nullable(),
  /** Ordem: sugerido primeiro, depois sortOrder. */
  templates: z.array(composedTemplateSchema),
  lastContact: z
    .object({ at: isoDateTimeSchema, byDisplayName: z.string(), templateName: z.string().nullable() })
    .nullable(),
});
export type WhatsappCompose = z.infer<typeof whatsappComposeSchema>;

export const createWhatsappContactRequestSchema = z.object({
  customerId: idSchema,
  templateId: idSchema.nullable().optional(),
  orderId: idSchema.nullable().optional(),
});
export type CreateWhatsappContactRequest = z.infer<typeof createWhatsappContactRequestSchema>;

export const whatsappContactCreatedSchema = z.object({ id: z.uuid(), createdAt: isoDateTimeSchema });
export type WhatsappContactCreated = z.infer<typeof whatsappContactCreatedSchema>;
