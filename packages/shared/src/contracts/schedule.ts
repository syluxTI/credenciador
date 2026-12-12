import { z } from 'zod';
import { dateOnlySchema, isoDateTimeSchema, optionalTextSchema, timeOfDaySchema } from '../fields.js';

/**
 * CRONOGRAMA E INFORMAÇÕES DO EVENTO (F16) — tela Cronograma.dc.html; CRUD em /painel/evento (aba Cronograma).
 *
 *   GET    /schedule        ALL_STAFF → ScheduleResponse
 *   POST   /schedule        ADMIN CreateScheduleItemRequest → 201 ScheduleItem   (auditoria schedule.created)
 *   PATCH  /schedule/:id    ADMIN UpdateScheduleItemRequest → ScheduleItem       (auditoria schedule.updated)
 *   DELETE /schedule/:id    ADMIN → 204                                          (auditoria schedule.deleted)
 *
 * Horários "HH:MM" no fuso do evento. "Agora" = item do dia de hoje cujo início ≤ agora < fim (ou < início do
 * próximo, quando não há fim). O cronograma real é carga do admin (pendência do doc 10): nada fictício no repositório.
 */

export const scheduleItemSchema = z.object({
  id: z.uuid(),
  day: dateOnlySchema,
  startTime: z.string(),
  endTime: z.string().nullable(),
  title: z.string(),
  speaker: z.string().nullable(),
  location: z.string().nullable(),
  isHighlight: z.boolean(),
  sortOrder: z.number().int(),
  /** Calculado no servidor: acontecendo agora. */
  isNow: z.boolean(),
  updatedAt: isoDateTimeSchema,
});
export type ScheduleItem = z.infer<typeof scheduleItemSchema>;

export const scheduleResponseSchema = z.object({
  eventName: z.string(),
  /** Quadro de informações: local, capacidade, caixa, ingressos. */
  info: z.object({
    venue: z.string().nullable(),
    capacity: z.number().int().nullable(),
    cashierLocation: z.string().nullable(),
    /** Nomes das categorias de ingresso ("VIP, Gold, Silver"). */
    ticketTypes: z.array(z.string()),
  }),
  days: z.array(
    z.object({
      date: dateOnlySchema,
      /** "Dia 1". */
      label: z.string(),
      /** "sexta, 20/11". */
      weekdayLabel: z.string(),
      isToday: z.boolean(),
      items: z.array(scheduleItemSchema),
    }),
  ),
});
export type ScheduleResponse = z.infer<typeof scheduleResponseSchema>;

export const createScheduleItemRequestSchema = z
  .object({
    day: dateOnlySchema,
    startTime: timeOfDaySchema,
    endTime: timeOfDaySchema.nullable().optional(),
    title: z.string().trim().min(2, 'Informe a atividade').max(160, 'Texto muito longo'),
    speaker: optionalTextSchema(160).optional(),
    location: optionalTextSchema(160).optional(),
    isHighlight: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  })
  .refine((data) => !data.endTime || data.endTime > data.startTime, {
    path: ['endTime'],
    error: 'O fim deve ser depois do início',
  });
export type CreateScheduleItemRequest = z.infer<typeof createScheduleItemRequestSchema>;
export type CreateScheduleItemInput = z.input<typeof createScheduleItemRequestSchema>;

export const updateScheduleItemRequestSchema = z
  .object({
    day: dateOnlySchema.optional(),
    startTime: timeOfDaySchema.optional(),
    endTime: timeOfDaySchema.nullable().optional(),
    title: z.string().trim().min(2).max(160).optional(),
    speaker: optionalTextSchema(160).optional(),
    location: optionalTextSchema(160).optional(),
    isHighlight: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Nenhuma alteração informada',
  });
export type UpdateScheduleItemRequest = z.infer<typeof updateScheduleItemRequestSchema>;
