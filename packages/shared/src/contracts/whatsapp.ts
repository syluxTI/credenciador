import { z } from 'zod';
import { idSchema, isoDateTimeSchema } from '../fields.js';

/**
 * ACESSO DA EQUIPE PELO WHATSAPP (uazapi) — somente ADMIN.
 * O "acesso" é o convite de primeiro login (link de uso único, 48 h). Nunca se envia senha.
 *
 *   GET    /whatsapp/connection            → WhatsappConnection   (consulta /instance/status ao vivo, timeout 10 s)
 *   PUT    /whatsapp/connection            SaveWhatsappConnectionRequest → WhatsappConnection (salva, testa e devolve)
 *   DELETE /whatsapp/connection            → WhatsappConnection   (remove a do banco; volta para o ambiente, se houver)
 *   GET    /users/access-messages          → AccessMessagesOverview
 *   POST   /users/access-messages/bulk     BulkAccessMessagesRequest → BulkAccessMessagesResponse
 *   POST   /users/access-messages/cancel   → CancelAccessMessagesResponse (cancela os QUEUED)
 *   POST   /users/:id/access-message       → AccessMessage (envio enfileirado; 409 com motivo em pt-BR)
 *
 * Erros: WHATSAPP_NOT_CONFIGURED (409). O token da uazapi nunca volta em resposta (só `tokenHint`).
 * Auditoria: whatsapp.connection.updated/removed, user.access_message.queued/sent/failed (sem token, link nem telefone).
 */

export const accessMessageStatusSchema = z.enum(['QUEUED', 'SENDING', 'SENT', 'FAILED', 'CANCELED']);
export type AccessMessageStatus = z.infer<typeof accessMessageStatusSchema>;

export const whatsappConnectionStateSchema = z.enum(['unconfigured', 'connected', 'disconnected', 'error']);
export type WhatsappConnectionState = z.infer<typeof whatsappConnectionStateSchema>;

export const whatsappConnectionSchema = z.object({
  configured: z.boolean(),
  source: z.enum(['database', 'env']).nullable(),
  baseUrl: z.string().nullable(),
  tokenHint: z.string().nullable(),
  state: whatsappConnectionStateSchema,
  connected: z.boolean(),
  error: z.string().nullable(),
  updatedAt: isoDateTimeSchema.nullable(),
});
export type WhatsappConnection = z.infer<typeof whatsappConnectionSchema>;

export const WHATSAPP_TOKEN_MIN = 8;
export const WHATSAPP_TOKEN_MAX = 300;

/** Server URL: https em produção (http só fora dele, validado na API), sem usuário/senha, query ou fragmento. */
export const whatsappBaseUrlSchema = z
  .string()
  .trim()
  .max(300)
  .superRefine((value, ctx) => {
    const match = /^(https?):\/\/([^\s/?#]+)(\/[^\s?#]*)?([?#].*)?$/i.exec(value);
    if (!match) {
      ctx.addIssue({ code: 'custom', message: 'Informe a Server URL completa, por exemplo https://sua-instancia.uazapi.com.' });
    } else if (match[2]?.includes('@')) {
      ctx.addIssue({ code: 'custom', message: 'A Server URL não pode ter usuário nem senha.' });
    } else if (match[4]) {
      ctx.addIssue({ code: 'custom', message: 'A Server URL não pode ter parâmetros nem fragmento.' });
    }
  })
  .transform((value) => value.replace(/\/+$/, ''));

export const saveWhatsappConnectionRequestSchema = z.object({
  baseUrl: whatsappBaseUrlSchema,
  /** Vazio ou ausente mantém o token salvo. */
  token: z
    .preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z
        .string()
        .trim()
        .min(WHATSAPP_TOKEN_MIN, `O token deve ter ao menos ${WHATSAPP_TOKEN_MIN} caracteres.`)
        .max(WHATSAPP_TOKEN_MAX)
        .optional(),
    )
    .optional(),
});
export type SaveWhatsappConnectionRequest = z.infer<typeof saveWhatsappConnectionRequestSchema>;

export const accessMessagesOverviewSchema = z.object({
  configured: z.boolean(),
  /** Pessoas que receberiam o envio em massa agora. */
  pendingTargets: z.number().int(),
  queue: z.object({ queued: z.number().int(), sending: z.number().int() }),
  last24h: z.object({ sent: z.number().int(), failed: z.number().int() }),
});
export type AccessMessagesOverview = z.infer<typeof accessMessagesOverviewSchema>;

export const bulkAccessMessagesRequestSchema = z.object({ confirm: z.literal('ENVIAR') });
export type BulkAccessMessagesRequest = z.infer<typeof bulkAccessMessagesRequestSchema>;

export const bulkAccessMessagesResponseSchema = z.object({ queued: z.number().int(), skipped: z.number().int() });
export type BulkAccessMessagesResponse = z.infer<typeof bulkAccessMessagesResponseSchema>;

export const cancelAccessMessagesResponseSchema = z.object({ canceled: z.number().int() });
export type CancelAccessMessagesResponse = z.infer<typeof cancelAccessMessagesResponseSchema>;

export const accessMessageSchema = z.object({
  id: idSchema,
  userId: idSchema,
  status: accessMessageStatusSchema,
  error: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  finishedAt: isoDateTimeSchema.nullable(),
});
export type AccessMessage = z.infer<typeof accessMessageSchema>;

/** Último envio de acesso da pessoa (em StaffUser). */
export const lastAccessMessageSchema = z.object({
  status: accessMessageStatusSchema,
  at: isoDateTimeSchema,
  error: z.string().nullable(),
});
export type LastAccessMessage = z.infer<typeof lastAccessMessageSchema>;
