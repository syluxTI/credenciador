import { z } from 'zod';
import { noticeKindSchema } from '../enums.js';

/**
 * WEB PUSH (doc 09 §4) — biblioteca web-push com chaves VAPID (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT).
 * Sem chaves o envio fica desligado (enabled=false) sem quebrar nada; o aviso continua chegando por SSE e no histórico.
 *
 *   GET  /push/config                  ALL_STAFF → PushConfig
 *   POST /push/subscriptions           ALL_STAFF PushSubscriptionRequest → 201 { id }  (mesmo endpoint: atualiza o dono)
 *   POST /push/subscriptions/remove    ALL_STAFF { endpoint } → 204
 *
 * Inscrição 404/410 no envio é apagada. iPhone só recebe com o app adicionado à tela de início (iOS 16.4+).
 * O service worker (generateSW + importScripts('/push-sw.js')) mostra a notificação com o ícone da coruja e abre `url`.
 */

export const pushConfigSchema = z.object({
  enabled: z.boolean(),
  /** Chave pública VAPID (base64url) para PushManager.subscribe; null quando desligado. */
  publicKey: z.string().nullable(),
});
export type PushConfig = z.infer<typeof pushConfigSchema>;

export const pushSubscriptionRequestSchema = z.object({
  endpoint: z.url({ protocol: /^https$/, error: 'Endpoint inválido' }).max(2048),
  keys: z.object({
    p256dh: z.string().min(16).max(200),
    auth: z.string().min(8).max(100),
  }),
});
export type PushSubscriptionRequest = z.infer<typeof pushSubscriptionRequestSchema>;

export const pushSubscriptionCreatedSchema = z.object({ id: z.uuid() });
export type PushSubscriptionCreated = z.infer<typeof pushSubscriptionCreatedSchema>;

export const removePushSubscriptionRequestSchema = z.object({ endpoint: z.string().min(1).max(2048) });
export type RemovePushSubscriptionRequest = z.infer<typeof removePushSubscriptionRequestSchema>;

/** Corpo (JSON) entregue ao service worker no evento `push`. */
export const pushPayloadSchema = z.object({
  /** "Mirante · Anderson" (comunicado) ou "Mirante". */
  title: z.string(),
  body: z.string(),
  kind: noticeKindSchema,
  /** Caminho da PWA aberto ao tocar (ex.: /avisos, /pedidos/<id>). */
  url: z.string(),
  /** Agrupa notificações do mesmo tipo (ex.: "venda"). */
  tag: z.string().optional(),
  noticeId: z.uuid().optional(),
});
export type PushPayload = z.infer<typeof pushPayloadSchema>;
