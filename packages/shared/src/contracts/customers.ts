import { z } from 'zod';
import { documentTypeSchema, ticketSourceSchema, ticketStatusSchema, ticketTierSchema } from '../enums.js';
import { documentSchema, isValidCnpj } from '../document.js';
import { BRAZIL_STATES } from './order-form.js';
import {
  emailSchema,
  idSchema,
  isoDateTimeSchema,
  optionalTextSchema,
  personNameSchema,
  phoneInputSchema,
  queryBooleanSchema,
  searchTermSchema,
} from '../fields.js';
import { pageQuerySchema, paginatedSchema, sortDirectionSchema } from '../pagination.js';
import { validationListItemSchema } from './validations.js';

/**
 * CLIENTES (visão da PORTA e da ADMINISTRAÇÃO) — base de participantes importada (Eduzz + Typeform).
 * A visão de VENDAS (lista de ativos, ficha, WhatsApp) fica em contracts/participants.ts.
 *
 *   GET   /customers/search               CHECKIN (CREDENTIALER|ADMIN) → CustomerSearchResponse  (busca da porta)
 *   GET   /customers/door-list            CHECKIN → DoorCustomerListResponse  (lista de clientes do credenciador,
 *                                         ajuste do PO em 18/11: paginada por nome; só quem tem ingresso no evento em
 *                                         operação; mesmos campos da busca da porta, sem e-mail/telefone)
 *   POST  /customers                      ALL_STAFF → CreateCustomerResponse  (cadastro rápido de cliente por qualquer
 *                                         perfil: cria a pessoa, um ingresso no evento em operação e, por padrão, o
 *                                         check-in de hoje — a pessoa entra na hora em "Clientes ativos"; auditado
 *                                         customer.created + ticket.created_at_door + ticket.validation.approved)
 *   GET   /customers                      ADMIN → Paginated<CustomerListItem>   (/painel/participantes)
 *   GET   /customers/:id                  ADMIN → CustomerDetail
 *   PATCH /customers/:id                  ADMIN → CustomerDetail   (correção de cadastro; auditado customer.updated)
 *   POST  /customers/:id/reveal-document  ADMIN → RevealDocumentResponse (auditado)
 *
 * O documento nunca sai completo nas listagens: sempre `documentMasked`.
 * O credenciador não recebe e-mail, telefone nem documento completo.
 */

// ── Busca da porta (credenciamento manual) ──────────────────────────────────
export const CUSTOMER_SEARCH_MIN_LENGTH = 2;
export const CUSTOMER_SEARCH_LIMIT = 20;

export const customerSearchQuerySchema = z.object({
  /**
   * Classificado por classifySearchTerm (docs/04 §3.2): CPF/CNPJ COMPLETO e válido (igualdade exata —
   * nunca prefixo, para não permitir reconstruir documentos), código do ingresso de origem ou nº do
   * pedido/fatura (igualdade exata) ou nome (parcial, sem acento, mínimo 3 letras).
   */
  q: z
    .string({ error: 'Digite um nome, CPF ou CNPJ' })
    .trim()
    .min(CUSTOMER_SEARCH_MIN_LENGTH, 'Digite ao menos 2 caracteres')
    .max(80, 'Busca muito longa'),
  eventId: idSchema.optional(),
});
export type CustomerSearchQuery = z.infer<typeof customerSearchQuerySchema>;

/** Ingresso como o credenciador o vê na busca. */
export const doorTicketSchema = z.object({
  id: z.uuid(),
  status: ticketStatusSchema,
  category: z.string().nullable(),
  categoryId: z.uuid().nullish(),
  area: z.string().nullish(),
  source: ticketSourceSchema,
  /** Identificadores da origem (não são dados pessoais): ajudam a conferir ingressos da Eduzz. */
  externalTicketId: z.string().nullable(),
  externalOrderId: z.string().nullable(),
  holderName: z.string().nullish(),
  validatedAt: isoDateTimeSchema.nullable(),
  validatedByName: z.string().nullable(),
});
export type DoorTicket = z.infer<typeof doorTicketSchema>;

export const customerSearchResultSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  documentMasked: z.string(),
  documentType: documentTypeSchema,
  company: z.string().nullable(),
  /** Ingressos do cliente no evento em operação. */
  tickets: z.array(doorTicketSchema),
});
export type CustomerSearchResult = z.infer<typeof customerSearchResultSchema>;

export const customerSearchResponseSchema = z.object({
  items: z.array(customerSearchResultSchema),
  /** true quando há mais resultados do que o limite — peça ao operador para refinar a busca. */
  truncated: z.boolean(),
});
export type CustomerSearchResponse = z.infer<typeof customerSearchResponseSchema>;

// ── Lista de clientes do credenciador ───────────────────────────────────────
export const DOOR_PRESENCE_FILTERS = ['ALL', 'PRESENT_TODAY', 'NOT_PRESENT_TODAY'] as const;
export const doorPresenceFilterSchema = z.enum(DOOR_PRESENCE_FILTERS);
export type DoorPresenceFilter = z.infer<typeof doorPresenceFilterSchema>;

export const doorCustomerListQuerySchema = pageQuerySchema.extend({
  /**
   * Opcional. CPF/CNPJ completo e válido → igualdade exata (nunca prefixo); senão nome ou empresa "contém", sem
   * acento, mínimo 2 caracteres (menos que isso → 422).
   */
  q: z
    .string()
    .trim()
    .max(80, 'Busca muito longa')
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
  /** PRESENT_TODAY: com check-in aprovado hoje (fuso do evento); NOT_PRESENT_TODAY: sem. */
  presence: doorPresenceFilterSchema.default('ALL'),
});
export type DoorCustomerListQuery = z.infer<typeof doorCustomerListQuerySchema>;
export type DoorCustomerListInput = z.input<typeof doorCustomerListQuerySchema>;

/** Itens por ordem alfabética do nome; `tickets` = ingressos do cliente no evento em operação. */
export const doorCustomerListResponseSchema = paginatedSchema(customerSearchResultSchema);
export type DoorCustomerListResponse = z.infer<typeof doorCustomerListResponseSchema>;

// ── Administração ───────────────────────────────────────────────────────────
export const customerListItemSchema = z.object({
  id: z.uuid(),
  /** Nome para exibição ("Nome não informado" quando a planilha não trouxe). */
  name: z.string(),
  /** true quando o cadastro importado não tem nome. */
  nameMissing: z.boolean(),
  documentMasked: z.string(),
  documentType: documentTypeSchema,
  email: z.string().nullable(),
  phone: z.string().nullable(),
  company: z.string().nullable(),
  /** Cruzamento duvidoso da importação (por nome) aguardando revisão. */
  needsReview: z.boolean(),
  ticketCount: z.number().int(),
  validatedCount: z.number().int(),
  pendingCount: z.number().int(),
  revokedCount: z.number().int(),
  createdAt: isoDateTimeSchema,
});
export type CustomerListItem = z.infer<typeof customerListItemSchema>;

export const listCustomersQuerySchema = pageQuerySchema.extend({
  /** Nome, CPF, CNPJ ou e-mail. */
  search: searchTermSchema,
  ticketStatus: ticketStatusSchema.optional(),
  needsReview: queryBooleanSchema.optional(),
  eventId: idSchema.optional(),
  importId: idSchema.optional(),
  sort: z.enum(['name', 'createdAt']).default('name'),
  direction: sortDirectionSchema.default('asc'),
});
export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;
export type ListCustomersInput = z.input<typeof listCustomersQuerySchema>;

export const customerListResponseSchema = paginatedSchema(customerListItemSchema);
export type CustomerListResponse = z.infer<typeof customerListResponseSchema>;

/** Ingresso dentro do detalhe do cliente (visão do administrador). */
export const customerTicketSchema = z.object({
  id: z.uuid(),
  event: z.object({ id: z.uuid(), name: z.string() }),
  status: ticketStatusSchema,
  source: ticketSourceSchema,
  category: z.string().nullable(),
  externalOrderId: z.string().nullable(),
  externalTicketId: z.string().nullable(),
  digitalIssuedAt: isoDateTimeSchema.nullable(),
  validatedAt: isoDateTimeSchema.nullable(),
  validatedByName: z.string().nullable(),
  revokedAt: isoDateTimeSchema.nullable(),
  revokedReason: z.string().nullable(),
  importId: z.uuid().nullable(),
  createdAt: isoDateTimeSchema,
});
export type CustomerTicket = z.infer<typeof customerTicketSchema>;

export const customerDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  nameMissing: z.boolean(),
  documentMasked: z.string(),
  documentType: documentTypeSchema,
  email: z.string().nullable(),
  phone: z.string().nullable(),
  phoneOriginal: z.string().nullable(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  revenueRange: z.string().nullable(),
  employeeCount: z.string().nullable(),
  /** CNPJ da empresa formatado (não é dado pessoal). */
  companyDocument: z.string().nullable(),
  needsReview: z.boolean(),
  reviewReason: z.string().nullable(),
  enrichedAt: isoDateTimeSchema.nullable(),
  tickets: z.array(customerTicketSchema),
  /** Histórico de tentativas de credenciamento de todos os ingressos do cliente (mais recentes primeiro). */
  validations: z.array(validationListItemSchema),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type CustomerDetail = z.infer<typeof customerDetailSchema>;

/** Correção de cadastro pela organização. O documento nunca é alterável. needsReview=false encerra a revisão. */
export const updateCustomerRequestSchema = z
  .object({
    name: personNameSchema.optional(),
    email: emailSchema.nullable().optional(),
    phone: phoneInputSchema.nullable().optional(),
    company: optionalTextSchema(160).optional(),
    jobTitle: optionalTextSchema(120).optional(),
    revenueRange: optionalTextSchema(80).optional(),
    employeeCount: optionalTextSchema(40).optional(),
    companyDocument: optionalTextSchema(18).optional(),
    needsReview: z.literal(false).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Nenhuma alteração informada',
  });
export type UpdateCustomerRequest = z.infer<typeof updateCustomerRequestSchema>;
export type UpdateCustomerInput = z.input<typeof updateCustomerRequestSchema>;

export const revealDocumentResponseSchema = z.object({
  /** Documento completo, já formatado (ex.: 123.456.789-09). */
  document: z.string(),
  documentType: documentTypeSchema,
});
export type RevealDocumentResponse = z.infer<typeof revealDocumentResponseSchema>;

// ── Cadastro rápido (qualquer perfil) ───────────────────────────────────────
export const optionalCnpjSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\D/g, ''))
  .refine((value) => value === '' || isValidCnpj(value), { error: 'CNPJ inválido' })
  .transform((value) => (value === '' ? null : value))
  .nullable();

const optionalZipCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\D/g, ''))
  .refine((value) => value === '' || value.length === 8, { error: 'CEP inválido' })
  .transform((value) => (value === '' ? null : value))
  .nullable();

const optionalStateSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((value) => value === '' || (BRAZIL_STATES as readonly string[]).includes(value), { error: 'Estado inválido' })
  .transform((value) => (value === '' ? null : value))
  .nullable();

/** Endereço da empresa no cadastro rápido: todos os campos opcionais (vazio vira null). */
export const createCustomerAddressSchema = z.object({
  zipCode: optionalZipCodeSchema.optional(),
  street: optionalTextSchema(160).optional(),
  number: optionalTextSchema(20).optional(),
  complement: optionalTextSchema(80).optional(),
  district: optionalTextSchema(80).optional(),
  city: optionalTextSchema(80).optional(),
  state: optionalStateSchema.optional(),
});
export type CreateCustomerAddress = z.infer<typeof createCustomerAddressSchema>;

/** Só nome e CPF/CNPJ são obrigatórios; o restante é opcional. */
export const createCustomerRequestSchema = z.object({
  name: personNameSchema,
  document: documentSchema,
  email: emailSchema.nullable().optional(),
  phone: phoneInputSchema.nullable().optional(),
  company: optionalTextSchema(160).optional(),
  jobTitle: optionalTextSchema(120).optional(),
  revenueRange: optionalTextSchema(80).optional(),
  employeeCount: optionalTextSchema(40).optional(),
  companyDocument: optionalCnpjSchema.optional(),
  address: createCustomerAddressSchema.nullable().optional(),
  /** Tipo do ingresso (categoria). Sem tipo, o ingresso nasce sem categoria. */
  tier: ticketTierSchema.nullable().optional(),
  /** Padrão true: registra o check-in de hoje para a pessoa aparecer em "Clientes ativos". */
  checkIn: z.boolean().default(true),
});
export type CreateCustomerRequest = z.infer<typeof createCustomerRequestSchema>;
export type CreateCustomerInput = z.input<typeof createCustomerRequestSchema>;

export const createCustomerResponseSchema = z.object({
  customerId: z.uuid(),
  ticketId: z.uuid(),
  /** O CPF/CNPJ já existia: a pessoa foi reaproveitada (campos vazios preenchidos) e nada foi sobrescrito. */
  existingCustomer: z.boolean(),
  /** O check-in de hoje foi registrado nesta chamada (false quando já existia ou checkIn=false). */
  checkedIn: z.boolean(),
});
export type CreateCustomerResponse = z.infer<typeof createCustomerResponseSchema>;

export const AREA_MAX_LENGTH = 40;

export const createAreaParticipantRequestSchema = z.object({
  name: personNameSchema,
  area: z.string({ error: 'Informe a área' }).trim().min(1, 'Informe a área').max(AREA_MAX_LENGTH, 'Área muito longa'),
  document: documentSchema.optional(),
  email: emailSchema.nullable().optional(),
  phone: phoneInputSchema.nullable().optional(),
});
export type CreateAreaParticipantRequest = z.infer<typeof createAreaParticipantRequestSchema>;
export type CreateAreaParticipantInput = z.input<typeof createAreaParticipantRequestSchema>;

export const createAreaParticipantResponseSchema = z.object({
  customerId: z.uuid(),
  ticketId: z.uuid(),
  existingCustomer: z.boolean(),
});
export type CreateAreaParticipantResponse = z.infer<typeof createAreaParticipantResponseSchema>;
