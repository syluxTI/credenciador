import { z } from 'zod';
import { roleSchema, userStatusSchema } from '../enums.js';
import { currentPasswordSchema, isoDateTimeSchema, newPasswordSchema } from '../fields.js';

/**
 * PERFIL — da própria pessoa (tudo derivado da sessão; nenhum id na rota). Perfis: ALL_STAFF.
 *
 *   GET    /profile                         → Profile
 *   PATCH  /profile/preferences             UpdatePreferencesRequest → Profile   (tela Avisos)
 *   PUT    /profile/photo                   multipart/form-data: file (jpeg|png|webp, ≤ FILE_MAX_BYTES) → Profile
 *   DELETE /profile/photo                   → Profile
 *   POST   /profile/change-password         → SessionResponse (sessão renovada; demais sessões encerradas)
 *   GET    /profile/sessions                → { items: SessionInfo[] }
 *   DELETE /profile/sessions/:id            → 204
 *   POST   /profile/sessions/revoke-others  → { revoked: number }
 *
 * Nome, CPF, WhatsApp, perfis e time são alterados só pelo admin (contracts/users.ts).
 */

export const profileSchema = z.object({
  id: z.uuid(),
  roles: z.array(roleSchema),
  status: userStatusSchema,
  name: z.string(),
  displayName: z.string(),
  firstName: z.string(),
  /** CPF mascarado (***.456.789-**) ou null. */
  cpfMasked: z.string().nullable(),
  /** Só dígitos com DDI ("5561998123344") ou null. */
  whatsapp: z.string().nullable(),
  email: z.string().nullable(),
  photoUrl: z.string().nullable(),
  teamName: z.string().nullable(),
  leader: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  preferences: z.object({
    /** Avisar a cada venda paga do time. */
    notifyEachSale: z.boolean(),
    /** Avisar quando a meta bater um marco. */
    notifyMilestone: z.boolean(),
  }),
  mustChangePassword: z.boolean(),
  passwordChangedAt: isoDateTimeSchema.nullable(),
  lastLoginAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});
export type Profile = z.infer<typeof profileSchema>;

export const updatePreferencesRequestSchema = z
  .object({
    notifyEachSale: z.boolean().optional(),
    notifyMilestone: z.boolean().optional(),
  })
  .refine((data) => data.notifyEachSale !== undefined || data.notifyMilestone !== undefined, {
    error: 'Nenhuma alteração informada',
  });
export type UpdatePreferencesRequest = z.infer<typeof updatePreferencesRequestSchema>;

export const changePasswordRequestSchema = z
  .object({
    currentPassword: currentPasswordSchema,
    newPassword: newPasswordSchema,
    newPasswordConfirmation: z.string({ error: 'Confirme a nova senha' }).min(1, 'Confirme a nova senha'),
  })
  .refine((data) => data.newPassword === data.newPasswordConfirmation, {
    path: ['newPasswordConfirmation'],
    error: 'As senhas não conferem',
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ['newPassword'],
    error: 'A nova senha deve ser diferente da atual',
  });
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const sessionInfoSchema = z.object({
  id: z.uuid(),
  /** true para a sessão que fez esta requisição. */
  current: z.boolean(),
  /** Descrição amigável do aparelho/navegador (derivada do user-agent). */
  device: z.string(),
  ip: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  lastSeenAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema,
});
export type SessionInfo = z.infer<typeof sessionInfoSchema>;

export const sessionListResponseSchema = z.object({ items: z.array(sessionInfoSchema) });
export type SessionListResponse = z.infer<typeof sessionListResponseSchema>;

export const revokeOtherSessionsResponseSchema = z.object({ revoked: z.number().int() });
export type RevokeOtherSessionsResponse = z.infer<typeof revokeOtherSessionsResponseSchema>;
