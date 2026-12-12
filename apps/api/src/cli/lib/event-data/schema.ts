import {
  ASSISTANT_KNOWLEDGE_MAX,
  PRODUCT_LOGO_KEYS,
  dateOnlySchema,
  isoDateTimeInputSchema,
} from '@credenciador/shared';
import { z } from 'zod';

const cents = z.number().int().min(1);

/** Formato do JSON de dados reais do evento (fora do git). Todos os blocos são opcionais. */
export const eventDataSchema = z
  .object({
    event: z
      .object({
        name: z.string().trim().min(2).max(160).optional(),
        days: z
          .array(dateOnlySchema)
          .min(1)
          .max(10)
          .refine((d) => d.every((x, i) => i === 0 || x > (d[i - 1] as string)), { error: 'Dias fora de ordem ou repetidos' })
          .optional(),
        goalWindowStart: dateOnlySchema.optional(),
        goalWindowEnd: dateOnlySchema.optional(),
        capacity: z.number().int().min(0).max(1_000_000).optional(),
        venue: z.string().trim().min(1).max(200).optional(),
        cashierLocation: z.string().trim().min(1).max(200).optional(),
        goalReferenceProduct: z.string().trim().min(2).max(80).optional(),
      })
      .strict()
      .optional(),
    ticketCategories: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
    products: z
      .array(
        z
          .object({
            name: z.string().trim().min(2).max(80),
            logoKey: z.enum(PRODUCT_LOGO_KEYS).optional(),
            description: z.string().trim().min(1).max(500).optional(),
            cashPriceCents: cents,
            installmentPriceCents: cents.optional(),
            maxInstallments: z.number().int().min(1).max(36).optional(),
            listCashPriceCents: cents.optional(),
            listInstallmentPriceCents: cents.optional(),
            deliverables: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
            seats: z.number().int().min(0).max(100_000).optional(),
            validUntil: isoDateTimeInputSchema.optional(),
            isActive: z.boolean().optional(),
            sortOrder: z.number().int().min(0).max(1000).optional(),
          })
          .strict(),
      )
      .max(200)
      .optional(),
    milestones: z
      .array(
        z
          .object({
            amountCents: cents,
            prize: z.string().trim().min(2).max(200),
            sortOrder: z.number().int().min(0).max(100).optional(),
          })
          .strict(),
      )
      .max(100)
      .optional(),
    assistantKnowledge: z.object({ content: z.string().max(ASSISTANT_KNOWLEDGE_MAX) }).strict().optional(),
  })
  .strict();

export type EventData = z.infer<typeof eventDataSchema>;
