import { z } from 'zod';
import { roleSchema } from '../enums.js';
import { currentPasswordSchema, isoDateTimeSchema, newPasswordSchema } from '../fields.js';

/**
 * ACESSO DA EQUIPE — sessão no servidor (cookie HttpOnly) + token CSRF em cabeçalho. Só a equipe tem conta.
 *
 *   POST /auth/login            público        → SessionResponse (+ Set-Cookie)
 *   POST /auth/logout           ALL_STAFF      → 204
 *   GET  /auth/session          ALL_STAFF      → SessionResponse (401 sem sessão; liberada com troca de senha pendente)
 *   POST /auth/invite/inspect   público        → InvitePreview   (Acesso.dc.html: "Olá, Mariana.")
 *   POST /auth/invite/accept    público        → 201 SessionResponse (+ Set-Cookie; status INVITED → ACTIVE)
 *
 * Login: identificador = CPF, WhatsApp (com DDD) ou e-mail + senha. 11 dígitos podem ser CPF ou celular: a API
 * procura as duas formas (cpf = dígitos; whatsapp = "55" + dígitos) e confere a senha do(s) candidato(s).
 * O admin do bootstrap e a equipe antiga continuam entrando pelo e-mail.
 *
 * Convite: link `${APP_URL}/convite#<token>` (o token vai no FRAGMENTO: nunca chega a logs de servidor). Uso único,
 * 48 h. Aceitar define a senha e abre a sessão; a FOTO é enviada logo depois por PUT /profile/photo (já autenticado).
 * Limites: inspect/accept 20/h por IP e 10/h por token-hash; falhas não revelam se o convite existiu (INVITE_INVALID).
 * Pessoa BLOCKED/DEACTIVATED: login → ACCOUNT_BLOCKED/ACCOUNT_DISABLED; INVITED sem senha → ACCOUNT_PENDING_INVITE.
 * Bloquear derruba todas as sessões na hora e envia `sessao:encerrada` pelo SSE.
 */

export const CSRF_HEADER = 'x-csrf-token';

/** Prazo do convite de primeiro acesso. */
export const INVITE_TTL_HOURS = 48;

// ── Sessão ──────────────────────────────────────────────────────────────────
export const sessionUserSchema = z.object({
  id: z.uuid(),
  roles: z.array(roleSchema),
  name: z.string(),
  /** "Mariana C." — tag, ranking e telão. */
  displayName: z.string(),
  /** "Mariana" — saudação "Olá, Mariana!". */
  firstName: z.string(),
  /** /api/v1/files/:id da foto (null = iniciais sobre cor de sub-marca). */
  photoUrl: z.string().nullable(),
  /** true enquanto a senha inicial não for trocada: só /profile/change-password é liberado. */
  mustChangePassword: z.boolean(),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

export const sessionResponseSchema = z.object({
  user: sessionUserSchema,
  /** Enviar em X-CSRF-Token em toda requisição POST/PUT/PATCH/DELETE. */
  csrfToken: z.string(),
  /** Limite absoluto da sessão. */
  expiresAt: isoDateTimeSchema,
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

// ── Login ───────────────────────────────────────────────────────────────────
export const loginRequestSchema = z.object({
  /** CPF, WhatsApp (com DDD) ou e-mail, com ou sem máscara. */
  identifier: z
    .string({ error: 'Informe seu CPF, WhatsApp ou e-mail' })
    .trim()
    .min(1, 'Informe seu CPF, WhatsApp ou e-mail')
    .max(254, 'Identificação inválida'),
  password: currentPasswordSchema,
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

// ── Convite (primeiro acesso da equipe) ─────────────────────────────────────
const inviteTokenSchema = z.string().min(20, 'Convite inválido').max(128, 'Convite inválido');

export const inviteInspectRequestSchema = z.object({ token: inviteTokenSchema });
export type InviteInspectRequest = z.infer<typeof inviteInspectRequestSchema>;

/** Dados mostrados na tela de primeiro acesso, só depois de o token conferir. */
export const invitePreviewSchema = z.object({
  firstName: z.string(),
  displayName: z.string(),
  roles: z.array(roleSchema),
  teamName: z.string().nullable(),
  eventName: z.string().nullable(),
  /** true quando a pessoa já tinha senha (convite de redefinição): a nova senha substitui a anterior. */
  replacesPassword: z.boolean(),
  expiresAt: isoDateTimeSchema,
});
export type InvitePreview = z.infer<typeof invitePreviewSchema>;

export const inviteAcceptRequestSchema = z
  .object({
    token: inviteTokenSchema,
    password: newPasswordSchema,
    passwordConfirmation: z.string({ error: 'Confirme a senha' }).min(1, 'Confirme a senha'),
  })
  .refine((data) => data.password === data.passwordConfirmation, {
    path: ['passwordConfirmation'],
    error: 'As senhas não conferem',
  });
export type InviteAcceptRequest = z.infer<typeof inviteAcceptRequestSchema>;
export type InviteAcceptInput = z.input<typeof inviteAcceptRequestSchema>;
