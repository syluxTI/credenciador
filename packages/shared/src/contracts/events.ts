import { z } from 'zod';
import { eventStatusSchema, ticketTierSchema } from '../enums.js';
import { dateOnlySchema, idSchema, isoDateTimeInputSchema, isoDateTimeSchema, optionalTextSchema } from '../fields.js';

/**
 * EVENTO — opera com um evento padrão (BRL Experience 2026); o modelo suporta vários.
 * Rotas que aceitam `eventId` usam o evento padrão quando ele é omitido.
 *
 *   GET   /public/config            público     → PublicConfig        (antes do login: nome do app, evento)
 *   GET   /events/current           ALL_STAFF   → Event               (BemVindo: "Evento ativo · Dia 20")
 *   GET   /events                   ADMIN       → { items: Event[] }
 *   PATCH /events/:id               ADMIN       → Event               (/painel/evento; auditoria event.updated)
 *   GET   /events/:id/categories    ALL_STAFF   → { items: TicketCategory[] }  (filtros VIP, Gold, Silver + contagem)
 */

/** Dados do evento que qualquer pessoa pode ver (abertura, formulário público). */
export const publicEventSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  venue: z.string().nullable(),
  startsAt: isoDateTimeSchema.nullable(),
  endsAt: isoDateTimeSchema.nullable(),
  /** Fuso IANA usado para exibir datas (ex.: America/Sao_Paulo). */
  timezone: z.string(),
  /** Dias do evento "AAAA-MM-DD" em ordem (Dia 1 = days[0]). */
  days: z.array(dateOnlySchema),
});
export type PublicEvent = z.infer<typeof publicEventSchema>;

export const eventSchema = publicEventSchema.extend({
  slug: z.string(),
  description: z.string().nullable(),
  status: eventStatusSchema,
  isDefault: z.boolean(),
  /** QR externo (crachá Eduzz) exige conferência do documento antes do check-in. */
  externalQrRequiresConfirmation: z.boolean(),
  goalWindowStart: dateOnlySchema.nullable(),
  goalWindowEnd: dateOnlySchema.nullable(),
  capacity: z.number().int().nullable(),
  expectedAttendance: z.number().int().nullable(),
  cashierLocation: z.string().nullable(),
  goalReferenceProductId: z.uuid().nullable(),
  /** Calculados no servidor no fuso do evento. */
  today: z.object({
    date: dateOnlySchema,
    /** 0 = Dia 1, 1 = Dia 2; null fora dos dias do evento. */
    dayIndex: z.number().int().nullable(),
    /** Hoje é dia de evento e o evento está ACTIVE ("Evento ativo · Dia 20"). */
    isLive: z.boolean(),
  }),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type Event = z.infer<typeof eventSchema>;

export const eventListResponseSchema = z.object({ items: z.array(eventSchema) });
export type EventListResponse = z.infer<typeof eventListResponseSchema>;

export const updateEventRequestSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome do evento').max(160, 'Nome muito longo').optional(),
    description: optionalTextSchema(2000).optional(),
    venue: optionalTextSchema(200).optional(),
    startsAt: isoDateTimeInputSchema.nullable().optional(),
    endsAt: isoDateTimeInputSchema.nullable().optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    status: eventStatusSchema.optional(),
    externalQrRequiresConfirmation: z.boolean().optional(),
    days: z
      .array(dateOnlySchema)
      .max(10, 'Dias demais')
      .refine((days) => days.every((day, index) => index === 0 || day > (days[index - 1] as string)), {
        error: 'Informe os dias em ordem, sem repetir',
      })
      .optional(),
    goalWindowStart: dateOnlySchema.nullable().optional(),
    goalWindowEnd: dateOnlySchema.nullable().optional(),
    capacity: z.number().int().min(0).max(1_000_000).nullable().optional(),
    expectedAttendance: z.number().int().min(0).max(1_000_000).nullable().optional(),
    cashierLocation: optionalTextSchema(200).optional(),
    goalReferenceProductId: idSchema.nullable().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Nenhuma alteração informada',
  })
  .refine(
    (data) => !data.startsAt || !data.endsAt || new Date(data.endsAt).getTime() >= new Date(data.startsAt).getTime(),
    { path: ['endsAt'], error: 'O término deve ser depois do início' },
  )
  .refine((data) => !data.goalWindowStart || !data.goalWindowEnd || data.goalWindowEnd >= data.goalWindowStart, {
    path: ['goalWindowEnd'],
    error: 'O fim da janela da meta deve ser depois do início',
  });
export type UpdateEventRequest = z.infer<typeof updateEventRequestSchema>;
export type UpdateEventInput = z.input<typeof updateEventRequestSchema>;

export const ticketCategorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Faixa do selo (ticketTierFromCategory); null = selo neutro. */
  tier: ticketTierSchema.nullable(),
  ticketCount: z.number().int(),
  /** Com check-in aprovado hoje (filtro "VIP 182" da lista de ativos). */
  activeTodayCount: z.number().int(),
});
export type TicketCategory = z.infer<typeof ticketCategorySchema>;

export const ticketCategoryListResponseSchema = z.object({ items: z.array(ticketCategorySchema) });
export type TicketCategoryListResponse = z.infer<typeof ticketCategoryListResponseSchema>;

/** Configuração pública carregada pela PWA antes do login (nada sensível). */
export const publicConfigSchema = z.object({
  /** "Mirante". */
  appName: z.string(),
  event: publicEventSchema.nullable(),
  /** Contato da organização exibido nas mensagens de ajuda. */
  supportContact: z.string().nullable(),
  /** Versão da API em execução (diagnóstico). */
  apiVersion: z.string(),
});
export type PublicConfig = z.infer<typeof publicConfigSchema>;

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  database: z.enum(['up', 'down']),
  version: z.string(),
  uptimeSeconds: z.number(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
