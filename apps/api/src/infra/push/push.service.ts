import { Injectable, Logger } from '@nestjs/common';
import type { PushPayload } from '@credenciador/shared';
import { sendNotification, setVapidDetails } from 'web-push';
import { AppConfig } from '../../config/app-config.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Falhas seguidas (que não 404/410) antes de descartar a inscrição. */
const MAX_FAILURES = 10;

/**
 * Web Push com VAPID. Sem as três variáveis fica DESLIGADO (`enabled = false`): nada quebra, o aviso continua
 * chegando por SSE e no histórico. Inscrição 404/410 é apagada. Conteúdo do payload: só texto do aviso.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  readonly enabled: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = config.env;
    let ready = false;
    if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT) {
      try {
        setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
        ready = true;
      } catch (error) {
        this.logger.warn(`Chaves VAPID inválidas; Web Push desligado (${error instanceof Error ? error.message : 'erro'}).`);
      }
    }
    this.enabled = ready;
  }

  get publicKey(): string | null {
    return this.enabled ? (this.config.env.VAPID_PUBLIC_KEY ?? null) : null;
  }

  /** Envia a todas as inscrições das pessoas. Nunca lança: falha de push não pode derrubar a operação. */
  async sendToUsers(userIds: readonly string[], payload: PushPayload): Promise<{ sent: number; removed: number }> {
    if (!this.enabled || userIds.length === 0) return { sent: 0, removed: 0 };
    const subscriptions = await this.prisma.pushSubscription.findMany({ where: { userId: { in: [...userIds] } } });
    const body = JSON.stringify(payload);
    let sent = 0;
    let removed = 0;
    await Promise.all(
      subscriptions.map(async (subscription) => {
        try {
          await sendNotification(
            { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
            body,
            { TTL: 3600, urgency: 'high' },
          );
          sent += 1;
          await this.prisma.pushSubscription.update({
            where: { id: subscription.id },
            data: { lastSuccessAt: new Date(), failureCount: 0 },
          });
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            removed += 1;
            await this.prisma.pushSubscription.deleteMany({ where: { id: subscription.id } });
            return;
          }
          const failures = subscription.failureCount + 1;
          if (failures >= MAX_FAILURES) {
            removed += 1;
            await this.prisma.pushSubscription.deleteMany({ where: { id: subscription.id } });
          } else {
            await this.prisma.pushSubscription.updateMany({
              where: { id: subscription.id },
              data: { failureCount: failures },
            });
          }
          this.logger.warn(`Push não entregue (status ${status ?? 'desconhecido'}).`);
        }
      }),
    );
    return { sent, removed };
  }
}
