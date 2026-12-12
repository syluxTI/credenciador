import { z } from 'zod';
import { roleSchema, rolesSchema, userStatusSchema } from '../enums.js';
import {
  cpfSchema,
  dateOnlySchema,
  displayNameSchema,
  emailSchema,
  idSchema,
  isoDateTimeSchema,
  optionalTextSchema,
  personNameSchema,
  searchTermSchema,
  whatsappSchema,
} from '../fields.js';
import { pageQuerySchema, paginatedSchema, sortDirectionSchema } from '../pagination.js';
import { lastAccessMessageSchema } from './whatsapp.js';

/**
 * EQUIPE (F1) — somente ADMIN. Tela Equipe.dc.html (celular) e /painel/equipe.
 *
 *   GET    /users                      → Paginated<StaffUser>           (busca por nome, CPF, WhatsApp; filtros)
 *   POST   /users                      CreateStaffUserRequest → 201 CreateStaffUserResponse (convite já gerado)
 *   POST   /users/batch                multipart/form-data: file (CSV/XLSX: Nome, CPF, WhatsApp, Perfil, Time)
 *                                      → BatchCreateUsersResponse (cria INVITED; convites saem um a um pelo botão)
 *   GET    /users/:id                  → StaffUserDetail
 *   PATCH  /users/:id                  UpdateStaffUserRequest → StaffUser
 *   POST   /users/:id/invite           → InviteLink (gera/reenvia; revoga o convite aberto anterior)
 *   POST   /users/:id/block            → StaffUser  (derruba as sessões na hora + SSE sessao:encerrada)
 *   POST   /users/:id/unblock          → StaffUser  (volta a ACTIVE, ou INVITED se nunca criou senha)
 *   POST   /users/:id/deactivate       → StaffUser  (sem apagar: vendas continuam creditadas; derruba sessões)
 *   POST   /users/:id/reactivate       → StaffUser
 *   GET    /users/:id/access-days      → { items: AccessDay[] }   (base das diárias)
 *   GET    /users/leaders              → { items: StaffUserRef[] } (pessoas com perfil LEADER, para o seletor)
 *
 * Regras: CPF, WhatsApp e e-mail únicos (CPF_IN_USE, WHATSAPP_IN_USE, EMAIL_IN_USE); não bloquear/desativar a si
 * mesmo nem tirar o próprio ADMIN (SELF_ACTION_FORBIDDEN); sempre resta um ADMIN ativo (LAST_ADMIN).
 * Auditoria: user.created/updated/invited/blocked/unblocked/deactivated/reactivated/batch_imported.
 * O token do convite aparece SÓ na resposta de criação/convite (nunca em log nem em listagem).
 */

export const staffUserRefSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  photoUrl: z.string().nullable(),
});
export type StaffUserRef = z.infer<typeof staffUserRefSchema>;

export const staffUserSchema = z.object({
  id: z.uuid(),
  roles: z.array(roleSchema),
  status: userStatusSchema,
  name: z.string(),
  displayName: z.string(),
  /** O admin vê o CPF completo da equipe (é ele quem cadastra). */
  cpf: z.string().nullable(),
  whatsapp: z.string().nullable(),
  email: z.string().nullable(),
  photoUrl: z.string().nullable(),
  teamName: z.string().nullable(),
  leader: staffUserRefSchema.nullable(),
  /** Convite aberto (não usado, não revogado) e quando expira. */
  pendingInviteExpiresAt: isoDateTimeSchema.nullable(),
  lastLoginAt: isoDateTimeSchema.nullable(),
  /** Envio de acesso pelo WhatsApp mais recente (null = nunca). */
  lastAccessMessage: lastAccessMessageSchema.nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type StaffUser = z.infer<typeof staffUserSchema>;

export const listUsersQuerySchema = pageQuerySchema.extend({
  /** Nome, nome de exibição, CPF ou WhatsApp. */
  search: searchTermSchema,
  role: roleSchema.optional(),
  status: userStatusSchema.optional(),
  teamName: z.string().trim().max(80).optional(),
  leaderId: idSchema.optional(),
  sort: z.enum(['name', 'createdAt', 'lastLoginAt']).default('name'),
  direction: sortDirectionSchema.default('asc'),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type ListUsersInput = z.input<typeof listUsersQuerySchema>;

export const userListResponseSchema = paginatedSchema(staffUserSchema).extend({
  /** Contagem do cabeçalho "38 ativos · 2 convidados". */
  counts: z.object({
    active: z.number().int(),
    invited: z.number().int(),
    blocked: z.number().int(),
    deactivated: z.number().int(),
  }),
});
export type UserListResponse = z.infer<typeof userListResponseSchema>;

export const createStaffUserRequestSchema = z.object({
  name: personNameSchema,
  /** Opcional: a API deriva "Mariana C." do nome (deriveDisplayName). */
  displayName: displayNameSchema.optional(),
  cpf: cpfSchema,
  whatsapp: whatsappSchema,
  email: emailSchema.nullable().optional(),
  roles: rolesSchema,
  teamName: optionalTextSchema(80).optional(),
  leaderId: idSchema.nullable().optional(),
});
export type CreateStaffUserRequest = z.infer<typeof createStaffUserRequestSchema>;
export type CreateStaffUserInput = z.input<typeof createStaffUserRequestSchema>;

/** Link do convite (exibido UMA vez; o admin envia pelo WhatsApp com um toque). */
export const inviteLinkSchema = z.object({
  /** `${APP_URL}/convite#<token>` */
  url: z.string(),
  /** https://wa.me/<whatsapp>?text=<mensagem com o link> (null se a pessoa não tem WhatsApp). */
  whatsappUrl: z.string().nullable(),
  expiresAt: isoDateTimeSchema,
});
export type InviteLink = z.infer<typeof inviteLinkSchema>;

export const createStaffUserResponseSchema = z.object({
  user: staffUserSchema,
  invite: inviteLinkSchema,
});
export type CreateStaffUserResponse = z.infer<typeof createStaffUserResponseSchema>;

export const updateStaffUserRequestSchema = z
  .object({
    name: personNameSchema.optional(),
    displayName: displayNameSchema.optional(),
    cpf: cpfSchema.optional(),
    whatsapp: whatsappSchema.optional(),
    email: emailSchema.nullable().optional(),
    roles: rolesSchema.optional(),
    teamName: optionalTextSchema(80).optional(),
    leaderId: idSchema.nullable().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Nenhuma alteração informada',
  });
export type UpdateStaffUserRequest = z.infer<typeof updateStaffUserRequestSchema>;
export type UpdateStaffUserInput = z.input<typeof updateStaffUserRequestSchema>;

export const accessDaySchema = z.object({
  /** "AAAA-MM-DD" no fuso do evento. */
  day: dateOnlySchema,
  firstSeenAt: isoDateTimeSchema,
  lastSeenAt: isoDateTimeSchema,
  device: z.string().nullable(),
});
export type AccessDay = z.infer<typeof accessDaySchema>;

export const accessDayListResponseSchema = z.object({ items: z.array(accessDaySchema) });
export type AccessDayListResponse = z.infer<typeof accessDayListResponseSchema>;

export const staffUserDetailSchema = staffUserSchema.extend({
  accessDays: z.array(accessDaySchema),
  /** Números rápidos para a ficha da pessoa. */
  stats: z.object({
    checkins: z.number().int(),
    paidOrders: z.number().int(),
    paidCents: z.number().int(),
  }),
});
export type StaffUserDetail = z.infer<typeof staffUserDetailSchema>;

export const leaderListResponseSchema = z.object({ items: z.array(staffUserRefSchema) });
export type LeaderListResponse = z.infer<typeof leaderListResponseSchema>;

// ── Cadastro em lote ────────────────────────────────────────────────────────
export const USER_BATCH_MAX_ROWS = 500;
/** Cabeçalhos aceitos (sem acento, minúsculas): nome, cpf, whatsapp, perfil (vários separados por vírgula), time, email. */
export const USER_BATCH_COLUMNS = ['nome', 'cpf', 'whatsapp', 'perfil', 'time', 'email'] as const;

export const batchCreateUsersResponseSchema = z.object({
  created: z.number().int(),
  /** Já existiam (mesmo CPF): nada alterado. */
  skipped: z.number().int(),
  errors: z.array(
    z.object({
      rowNumber: z.number().int(),
      message: z.string(),
    }),
  ),
  users: z.array(staffUserSchema),
});
export type BatchCreateUsersResponse = z.infer<typeof batchCreateUsersResponseSchema>;
