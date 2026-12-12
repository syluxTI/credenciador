import { z } from 'zod';
import { noticeKindSchema, roleSchema } from '../enums.js';
import { dateOnlySchema, idSchema, isoDateTimeInputSchema, isoDateTimeSchema } from '../fields.js';
import { pageQuerySchema, paginatedSchema } from '../pagination.js';

/**
 * AVISOS E COMUNICADOS (F14, F15) — telas Avisos.dc.html e Comunicado.dc.html (/painel/comunicados).
 *
 *   GET  /notices                       ALL_STAFF → NoticeListResponse   (só os destinados a mim, mais novos primeiro)
 *   GET  /notices/unread-count          ALL_STAFF → { unreadCount }      (sino do Início)
 *   POST /notices/read                  ALL_STAFF MarkNoticesReadRequest → { unreadCount }
 *   POST /announcements                 ADMIN CreateAnnouncementRequest → 201 Announcement  (agora ou agendado)
 *   GET  /announcements                 ADMIN ?day= → { items: Announcement[] }  ("Enviados hoje" com leituras)
 *   POST /announcements/:id/cancel      ADMIN → Announcement   (só agendado ainda não enviado)
 *   GET  /announcements/audience-count  ADMIN ?roles=SELLER,CASHIER → { count }  ("Enviar para 40 pessoas")
 *   (preferências "avisar a cada venda" / "avisar quando bater um marco": PATCH /profile/preferences)
 *
 * Destinatários: targetUserIds (avisos pessoais: formulário preenchido, decisão de aprovação) OU audienceRoles
 * (vazio = toda a equipe ativa). Entrega: SSE aviso:novo (app aberto) + Web Push (app fechado). As preferências valem
 * só para o PUSH de SALE e MILESTONE; o histórico sempre registra. Agendados: o servidor varre a cada 30 s
 * (FOR UPDATE SKIP LOCKED), marca sent_at e entrega. Avisos automáticos (doc 09 §2) são gerados pelos módulos de
 * vendas, meta e aprovações via NotificationService (fundação da API).
 */

export const noticeItemSchema = z.object({
  id: z.uuid(),
  kind: noticeKindSchema,
  title: z.string().nullable(),
  body: z.string(),
  author: z.object({ id: z.uuid(), displayName: z.string(), photoUrl: z.string().nullable() }).nullable(),
  sentAt: isoDateTimeSchema,
  read: z.boolean(),
  /** Navegação: { orderId?, milestoneId?, approvalId?, approvalKind? }. */
  metadata: z.record(z.string(), z.string()),
});
export type NoticeItem = z.infer<typeof noticeItemSchema>;

export const listNoticesQuerySchema = pageQuerySchema.extend({
  kind: noticeKindSchema.optional(),
});
export type ListNoticesQuery = z.infer<typeof listNoticesQuerySchema>;
export type ListNoticesInput = z.input<typeof listNoticesQuerySchema>;

export const noticeListResponseSchema = paginatedSchema(noticeItemSchema).extend({
  unreadCount: z.number().int(),
});
export type NoticeListResponse = z.infer<typeof noticeListResponseSchema>;

export const unreadCountSchema = z.object({ unreadCount: z.number().int() });
export type UnreadCount = z.infer<typeof unreadCountSchema>;

export const markNoticesReadRequestSchema = z
  .object({
    ids: z.array(idSchema).max(200).optional(),
    all: z.boolean().optional(),
  })
  .refine((data) => data.all === true || (data.ids !== undefined && data.ids.length > 0), {
    error: 'Informe os avisos lidos',
  });
export type MarkNoticesReadRequest = z.infer<typeof markNoticesReadRequestSchema>;

export const createAnnouncementRequestSchema = z.object({
  body: z.string({ error: 'Escreva a mensagem' }).trim().min(3, 'Mensagem muito curta').max(500, 'Mensagem muito longa'),
  /** Vazio = toda a equipe. */
  audienceRoles: z.array(roleSchema).max(5).default([]),
  /** Ausente = enviar agora. Precisa ser no futuro (até 30 dias). */
  scheduledFor: isoDateTimeInputSchema.optional(),
});
export type CreateAnnouncementRequest = z.infer<typeof createAnnouncementRequestSchema>;
export type CreateAnnouncementInput = z.input<typeof createAnnouncementRequestSchema>;

export const announcementSchema = z.object({
  id: z.uuid(),
  body: z.string(),
  audienceRoles: z.array(roleSchema),
  author: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  scheduledFor: isoDateTimeSchema.nullable(),
  sentAt: isoDateTimeSchema.nullable(),
  canceledAt: isoDateTimeSchema.nullable(),
  /** Pessoas ativas no público no momento do envio (ou agora, se agendado). */
  recipientCount: z.number().int(),
  readCount: z.number().int(),
  createdAt: isoDateTimeSchema,
});
export type Announcement = z.infer<typeof announcementSchema>;

export const listAnnouncementsQuerySchema = z.object({
  /** "AAAA-MM-DD" no fuso do evento; padrão hoje. Agendados futuros sempre aparecem. */
  day: dateOnlySchema.optional(),
});
export type ListAnnouncementsQuery = z.infer<typeof listAnnouncementsQuerySchema>;

export const announcementListResponseSchema = z.object({ items: z.array(announcementSchema) });
export type AnnouncementListResponse = z.infer<typeof announcementListResponseSchema>;

export const audienceCountQuerySchema = z.object({
  /** Lista separada por vírgula; vazio = toda a equipe. */
  roles: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((value) => (value ? value.split(',').filter((role) => role !== '') : []))
    .pipe(z.array(roleSchema)),
});
export type AudienceCountQuery = z.infer<typeof audienceCountQuerySchema>;

export const audienceCountSchema = z.object({ count: z.number().int() });
export type AudienceCount = z.infer<typeof audienceCountSchema>;
