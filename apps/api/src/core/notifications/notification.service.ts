import { Injectable, Logger } from '@nestjs/common';
import {
  fileUrl,
  type NoticeItem,
  type NoticeKind,
  type PushPayload,
  type Role,
} from '@credenciador/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { PushService } from '../../infra/push/push.service.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';

export interface NotifyInput {
  eventId?: string | null;
  kind: NoticeKind;
  body: string;
  /** "Anderson" nos comunicados; ausente = "Mirante". */
  title?: string | null;
  /** Vazio/ausente (e sem `targetUserIds`) = toda a equipe ativa. */
  audienceRoles?: readonly Role[];
  /** Avisos pessoais (formulário preenchido, decisão de aprovação). */
  targetUserIds?: readonly string[];
  authorId?: string | null;
  /** Navegação: { orderId?, milestoneId?, approvalId?, approvalKind? }. Sem dados pessoais. */
  metadata?: Record<string, string>;
  /** Caminho da PWA aberto ao tocar na notificação push. Padrão: /avisos. */
  url?: string;
  /** Agendado: grava sem enviar (sent_at fica nulo; a fatia COMMS varre e chama deliver). */
  scheduledFor?: Date | null;
}

const PUSH_TAG: Partial<Record<NoticeKind, string>> = { SALE: 'venda', MILESTONE: 'marco' };

/**
 * Avisos (F14): grava em `notices`, entrega por SSE (`aviso:novo`, app aberto) e por Web Push (app fechado).
 *
 *   notify(input)      sem `tx`: grava e entrega.
 *   notify(input, tx)  com `tx`: SÓ grava (dentro da transação do chamador) e devolve o id; chame
 *                      `deliver(id)` DEPOIS do commit, para ninguém ser avisado de algo que deu rollback.
 *
 * As preferências da pessoa (avisar cada venda, avisar marco) valem só para o PUSH de SALE e MILESTONE; o
 * histórico e o SSE sempre registram. A entrega nunca lança: falha de push/SSE não desfaz a operação de negócio.
 */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
  ) {}

  async notify(input: NotifyInput, tx?: DbClient): Promise<{ id: string }> {
    const scheduled = input.scheduledFor ?? null;
    const row = await (tx ?? this.prisma).notice.create({
      data: {
        eventId: input.eventId ?? null,
        kind: input.kind,
        title: input.title ?? null,
        body: input.body.slice(0, 1000),
        audienceRoles: [...(input.audienceRoles ?? [])],
        targetUserIds: [...(input.targetUserIds ?? [])],
        authorId: input.authorId ?? null,
        scheduledFor: scheduled,
        sentAt: scheduled ? null : new Date(),
        metadata: { ...(input.metadata ?? {}), ...(input.url ? { url: input.url } : {}) },
      },
      select: { id: true },
    });
    if (!tx && !scheduled) await this.deliver(row.id);
    return row;
  }

  /** Entrega o aviso já gravado (SSE + push). Chamar depois do commit. Idempotência é do chamador. */
  async deliver(noticeId: string): Promise<void> {
    try {
      const notice = await this.prisma.notice.findUnique({
        where: { id: noticeId },
        include: { author: { select: { id: true, displayName: true, photoFileId: true } } },
      });
      if (!notice || notice.canceledAt) return;

      const recipients = await this.recipients(notice.targetUserIds, notice.audienceRoles);
      if (recipients.length === 0) return;

      const metadata = this.stringMetadata(notice.metadata);
      const item: NoticeItem = {
        id: notice.id,
        kind: notice.kind,
        title: notice.title,
        body: notice.body,
        author: notice.author
          ? {
              id: notice.author.id,
              displayName: notice.author.displayName,
              photoUrl: notice.author.photoFileId ? fileUrl(notice.author.photoFileId) : null,
            }
          : null,
        sentAt: (notice.sentAt ?? new Date()).toISOString(),
        read: false,
        metadata: Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== 'url')),
      };
      this.realtime.publish('aviso:novo', { notice: item }, { userIds: recipients.map((r) => r.id) });

      if (!this.push.enabled) return;
      const wantsPush = recipients.filter((r) =>
        notice.kind === 'SALE' ? r.notifyEachSale : notice.kind === 'MILESTONE' ? r.notifyMilestone : true,
      );
      const payload: PushPayload = {
        title: notice.title ? `Mirante · ${notice.title}` : 'Mirante',
        body: notice.body,
        kind: notice.kind,
        url: metadata['url'] ?? '/avisos',
        noticeId: notice.id,
        ...(PUSH_TAG[notice.kind] ? { tag: PUSH_TAG[notice.kind] } : {}),
      };
      await this.push.sendToUsers(
        wantsPush.map((r) => r.id),
        payload,
      );
    } catch (error) {
      this.logger.error(`Falha ao entregar o aviso: ${error instanceof Error ? error.message : 'erro'}`);
    }
  }

  /** Pessoas ativas do público: ids pessoais OU perfis; sem nenhum dos dois, toda a equipe ativa. */
  private recipients(
    targetUserIds: readonly string[],
    audienceRoles: readonly Role[],
  ): Promise<Array<{ id: string; notifyEachSale: boolean; notifyMilestone: boolean }>> {
    const where: Prisma.UserWhereInput =
      targetUserIds.length === 0 && audienceRoles.length === 0
        ? { status: 'ACTIVE' }
        : {
            status: 'ACTIVE',
            OR: [
              ...(targetUserIds.length > 0 ? [{ id: { in: [...targetUserIds] } }] : []),
              ...(audienceRoles.length > 0 ? [{ roles: { hasSome: [...audienceRoles] } }] : []),
            ],
          };
    return this.prisma.user.findMany({ where, select: { id: true, notifyEachSale: true, notifyMilestone: true } });
  }

  private stringMetadata(value: Prisma.JsonValue): Record<string, string> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).flatMap(([k, v]): [string, string][] =>
        typeof v === 'string' || typeof v === 'number' ? [[k, String(v)]] : [],
      ),
    );
  }
}
