import { z } from 'zod';
import { checkinIncidentKindSchema } from '../enums.js';
import {
  dateOnlySchema,
  emailSchema,
  idSchema,
  isoDateTimeSchema,
  optionalTextSchema,
  personNameSchema,
  phoneInputSchema,
} from '../fields.js';
import { pageQuerySchema, paginatedSchema } from '../pagination.js';
import { AREA_MAX_LENGTH } from './customers.js';
import { publicEventSchema } from './events.js';
import { validationListItemSchema } from './validations.js';

/**
 * CREDENCIAMENTO: resumo da porta, ocorrências e correção de cadastro (F4). Tela Scanner.dc.html
 * ("Portão A · 1.284 de 3.000 presentes") e CheckinOk.dc.html ("Corrigir dados").
 *
 *   GET  /checkin/summary        CHECKIN (CREDENTIALER|ADMIN) → CheckinSummary   (substitui /dashboard/credentialer)
 *   POST /checkin/incidents      CHECKIN → 201 CheckinIncident   (pessoa fora da base; as demais o motor grava sozinho)
 *   GET  /checkin/incidents      ADMIN   → Paginated<CheckinIncident>
 *   POST /checkin/corrections    CHECKIN → CheckinCorrectionResponse  (corrige nome/e-mail/empresa/cargo do participante;
 *                                grava ocorrência DATA_CORRECTED + auditoria checkin.data_corrected)
 *
 * Ocorrências gravadas automaticamente por POST /tickets/validate: INVALID_QR (QR não encontrado/ilegível; guarda só
 * o HMAC do conteúdo) e ALREADY_USED_TODAY. Tabela append-only.
 */

export const checkinSummarySchema = z.object({
  event: publicEventSchema,
  /** Hoje no fuso do evento. */
  eventDay: dateOnlySchema,
  /** Participantes com check-in aprovado hoje ("presentes"). */
  presentToday: z.number().int(),
  /** Público esperado (events.expected_attendance) ou, sem ele, ingressos autorizados. */
  expected: z.number().int(),
  /** Check-ins aprovados por este usuário hoje. */
  myCheckinsToday: z.number().int(),
  /** Últimas tentativas deste usuário (faixa "Último: Nome · categoria · hh:mm"). */
  recent: z.array(validationListItemSchema),
  generatedAt: isoDateTimeSchema,
});
export type CheckinSummary = z.infer<typeof checkinSummarySchema>;

export const checkinIncidentSchema = z.object({
  id: z.uuid(),
  kind: checkinIncidentKindSchema,
  eventDay: dateOnlySchema,
  ticketId: z.uuid().nullable(),
  customer: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  personName: z.string().nullable(),
  note: z.string().nullable(),
  entryPoint: z.string().nullable(),
  reportedBy: z.object({ id: z.uuid(), displayName: z.string() }),
  createdAt: isoDateTimeSchema,
});
export type CheckinIncident = z.infer<typeof checkinIncidentSchema>;

/** Registro manual (o credenciador não achou a pessoa na base). */
export const createCheckinIncidentRequestSchema = z.object({
  kind: z.literal('NOT_IN_BASE'),
  personName: personNameSchema,
  note: optionalTextSchema(300).optional(),
  entryPoint: z.string().trim().max(60).optional(),
});
export type CreateCheckinIncidentRequest = z.infer<typeof createCheckinIncidentRequestSchema>;

export const listCheckinIncidentsQuerySchema = pageQuerySchema.extend({
  kind: checkinIncidentKindSchema.optional(),
  eventDay: dateOnlySchema.optional(),
  eventId: idSchema.optional(),
});
export type ListCheckinIncidentsQuery = z.infer<typeof listCheckinIncidentsQuerySchema>;
export type ListCheckinIncidentsInput = z.input<typeof listCheckinIncidentsQuerySchema>;

export const checkinIncidentListResponseSchema = paginatedSchema(checkinIncidentSchema);
export type CheckinIncidentListResponse = z.infer<typeof checkinIncidentListResponseSchema>;

/** "Corrigir dados" depois do check-in. Telefone NÃO (só CLIENT_DESK pela ficha); documento nunca. */
export const checkinCorrectionRequestSchema = z
  .object({
    ticketId: idSchema,
    name: personNameSchema.optional(),
    email: emailSchema.nullable().optional(),
    phone: phoneInputSchema.optional(),
    company: optionalTextSchema(160).optional(),
    jobTitle: optionalTextSchema(120).optional(),
    area: z.string().trim().max(AREA_MAX_LENGTH, 'Área muito longa').optional(),
    categoryId: idSchema.nullable().optional(),
    note: optionalTextSchema(300).optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.email !== undefined ||
      data.phone !== undefined ||
      data.company !== undefined ||
      data.jobTitle !== undefined ||
      data.area !== undefined ||
      data.categoryId !== undefined,
    { error: 'Nenhuma alteração informada' },
  );
export type CheckinCorrectionRequest = z.infer<typeof checkinCorrectionRequestSchema>;

export const checkinCorrectionResponseSchema = z.object({
  customerId: z.uuid(),
  name: z.string(),
  company: z.string().nullable(),
  jobTitle: z.string().nullable(),
  incidentId: z.uuid(),
});
export type CheckinCorrectionResponse = z.infer<typeof checkinCorrectionResponseSchema>;
