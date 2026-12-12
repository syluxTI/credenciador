import { z } from 'zod';
import { documentTypeSchema, validationMethodSchema, validationOutcomeSchema } from '../enums.js';
import { dateOnlySchema, idSchema, isoDateTimeInputSchema, isoDateTimeSchema, searchTermSchema } from '../fields.js';
import { pageQuerySchema, paginatedSchema, sortDirectionSchema } from '../pagination.js';

/**
 * HISTÓRICO DE CREDENCIAMENTOS — somente leitura (os registros são imutáveis).
 *
 *   GET /validations   CHECKIN: ADMIN → todas · CREDENTIALER → apenas as próprias (o filtro é imposto no backend)
 */

export const validationListItemSchema = z.object({
  id: z.uuid(),
  outcome: validationOutcomeSchema,
  method: validationMethodSchema,
  createdAt: isoDateTimeSchema,
  /** Dia do evento a que o check-in se refere. */
  eventDay: dateOnlySchema,
  entryPoint: z.string().nullable(),
  ticket: z.object({
    id: z.uuid(),
    category: z.string().nullable(),
  }),
  customer: z.object({
    id: z.uuid(),
    name: z.string(),
    documentMasked: z.string(),
    documentType: documentTypeSchema,
  }),
  validatedBy: z.object({
    id: z.uuid(),
    name: z.string(),
  }),
});
export type ValidationListItem = z.infer<typeof validationListItemSchema>;

export const listValidationsQuerySchema = pageQuerySchema.extend({
  outcome: validationOutcomeSchema.optional(),
  method: validationMethodSchema.optional(),
  /** Só ADMIN; para CREDENTIALER o backend força o próprio usuário. */
  validatedById: idSchema.optional(),
  /** Nome ou documento do cliente. */
  search: searchTermSchema,
  from: isoDateTimeInputSchema.optional(),
  to: isoDateTimeInputSchema.optional(),
  eventDay: dateOnlySchema.optional(),
  eventId: idSchema.optional(),
  direction: sortDirectionSchema.default('desc'),
});
export type ListValidationsQuery = z.infer<typeof listValidationsQuerySchema>;
export type ListValidationsInput = z.input<typeof listValidationsQuerySchema>;

export const validationListResponseSchema = paginatedSchema(validationListItemSchema);
export type ValidationListResponse = z.infer<typeof validationListResponseSchema>;
