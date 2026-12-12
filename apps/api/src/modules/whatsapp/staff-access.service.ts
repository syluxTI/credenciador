import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type {
  AccessMessage,
  AccessMessagesOverview,
  BulkAccessMessagesResponse,
  CancelAccessMessagesResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { AppConfig } from '../../config/app-config.js';
import { type Prisma, type StaffAccessMessage } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { InviteService } from '../auth/invite.service.js';
import { fatalReason, sendText, UazapiError } from './uazapi-client.js';
import { WhatsappConnectionService } from './whatsapp-connection.service.js';

const SWEEP_INTERVAL_MS = 30_000;
const STALE_SENDING_MS = 2 * 60_000;
const BULK_LOCK = 'mirante:whatsapp:access-bulk';
const MAX_ERROR = 300;

const MSG_INTERRUPTED = 'Envio interrompido (o servidor reiniciou). Envie de novo.';
const MSG_TIMEOUT = 'Tempo esgotado: a mensagem pode ter chegado. Confira com a pessoa antes de reenviar.';

/** Mensagem curta e sem dados pessoais: tira URLs e sequências de 8+ dígitos. */
export function sanitizeError(message: string): string {
  return message
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\d{8,}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_ERROR);
}

/** Fila de envio do acesso (convite) da equipe pelo WhatsApp, com worker no processo da API apoiado no banco. */
@Injectable()
export class StaffAccessService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(StaffAccessService.name);
  private timer: NodeJS.Timeout | null = null;
  private loop: Promise<void> | null = null;
  private stopped = false;
  private wake: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly invites: InviteService,
    private readonly connection: WhatsappConnectionService,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    void this.recoverInterrupted().then(() => this.kick());
    // A varredura também destrava envio preso em SENDING (erro inesperado no meio do laço), não só no reinício.
    this.timer = setInterval(() => void this.recoverInterrupted().then(() => this.kick()), SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.wake?.();
    await this.loop?.catch(() => undefined);
  }

  // ── Consulta ──────────────────────────────────────────────────────────────

  private targetsWhere(now: Date): Prisma.UserWhereInput {
    return {
      status: { in: ['ACTIVE', 'INVITED'] },
      NOT: { roles: { isEmpty: true } },
      whatsapp: { not: null },
      lastLoginAt: null,
      accessMessages: {
        none: {
          OR: [
            { status: { in: ['QUEUED', 'SENDING'] } },
            { status: 'SENT', invite: { usedAt: null, revokedAt: null, expiresAt: { gt: now } } },
          ],
        },
      },
    };
  }

  async overview(): Promise<AccessMessagesOverview> {
    const now = new Date();
    const since = new Date(now.getTime() - 24 * 3_600_000);
    const [configured, pendingTargets, queued, sending, sent, failed] = await Promise.all([
      this.connection.isConfigured(),
      this.prisma.user.count({ where: this.targetsWhere(now) }),
      this.prisma.staffAccessMessage.count({ where: { status: 'QUEUED' } }),
      this.prisma.staffAccessMessage.count({ where: { status: 'SENDING' } }),
      this.prisma.staffAccessMessage.count({ where: { status: 'SENT', finishedAt: { gte: since } } }),
      this.prisma.staffAccessMessage.count({ where: { status: 'FAILED', createdAt: { gte: since } } }),
    ]);
    return {
      configured,
      pendingTargets,
      queue: { queued, sending },
      last24h: { sent, failed },
    };
  }

  // ── Enfileirar ────────────────────────────────────────────────────────────

  async enqueueOne(userId: string, actor: AuthUser, request: Request): Promise<AccessMessage> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppException('NOT_FOUND', 404, 'Pessoa não encontrada.');
    if (user.status === 'BLOCKED' || user.status === 'DEACTIVATED') {
      throw new AppException('INVITE_NOT_ALLOWED', 409, 'Libere o acesso da pessoa antes de enviar.');
    }
    if (!user.whatsapp) {
      throw new AppException('CONFLICT', 409, 'Esta pessoa não tem WhatsApp cadastrado.');
    }
    if (!(await this.connection.isConfigured())) {
      throw new AppException('WHATSAPP_NOT_CONFIGURED', 409, 'Configure a conexão do WhatsApp em Configurações antes de enviar.');
    }
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${BULK_LOCK}))`;
      const open = await tx.staffAccessMessage.findFirst({ where: { userId, status: { in: ['QUEUED', 'SENDING'] } } });
      if (open) {
        throw new AppException('CONFLICT', 409, 'Já existe um envio na fila ou em andamento para esta pessoa.');
      }
      const created = await tx.staffAccessMessage.create({ data: { userId, requestedById: actor.id } });
      await this.audit.record(
        {
          action: 'user.access_message.queued',
          outcome: 'SUCCESS',
          actor: { userId: actor.id, roles: actor.roles, label: actor.name },
          entityType: 'user',
          entityId: userId,
          request,
        },
        tx,
      );
      return created;
    });
    this.kick();
    return this.present(row);
  }

  async enqueueBulk(actor: AuthUser, request: Request): Promise<BulkAccessMessagesResponse> {
    if (!(await this.connection.isConfigured())) {
      throw new AppException('WHATSAPP_NOT_CONFIGURED', 409, 'Configure a conexão do WhatsApp em Configurações antes de enviar.');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${BULK_LOCK}))`;
      const now = new Date();
      const targets = await tx.user.findMany({ where: this.targetsWhere(now), select: { id: true }, orderBy: { name: 'asc' } });
      // Quem seria elegível, mas já tem envio na fila ou convite aberto enviado.
      const skipped = await tx.user.count({
        where: {
          status: { in: ['ACTIVE', 'INVITED'] },
          NOT: { roles: { isEmpty: true } },
          whatsapp: { not: null },
          lastLoginAt: null,
          accessMessages: { some: {} },
          id: { notIn: targets.map((t) => t.id) },
        },
      });
      if (targets.length > 0) {
        const base = Date.now();
        // created_at crescente preserva a ordem da lista na fila.
        await tx.staffAccessMessage.createMany({
          data: targets.map((t, i) => ({ userId: t.id, requestedById: actor.id, createdAt: new Date(base + i) })),
        });
      }
      await this.audit.record(
        {
          action: 'user.access_message.queued',
          outcome: 'SUCCESS',
          actor: { userId: actor.id, roles: actor.roles, label: actor.name },
          entityType: 'user',
          metadata: { bulk: true, queued: targets.length, skipped },
          request,
        },
        tx,
      );
      return { queued: targets.length, skipped };
    });
    this.kick();
    return result;
  }

  async cancelQueued(): Promise<CancelAccessMessagesResponse> {
    const result = await this.prisma.staffAccessMessage.updateMany({
      where: { status: 'QUEUED' },
      data: { status: 'CANCELED', finishedAt: new Date() },
    });
    return { canceled: result.count };
  }

  // ── Worker ────────────────────────────────────────────────────────────────

  /** "Cutuca" o worker: se não há laço rodando, começa um. */
  kick(): void {
    if (this.stopped || this.loop) return;
    this.loop = this.run()
      .catch((error: unknown) => {
        this.logger.warn(`Falha no envio de acessos: ${error instanceof Error ? error.name : 'erro'}`);
      })
      .finally(() => {
        this.loop = null;
      });
  }

  /** Para os testes: espera a fila (QUEUED/SENDING) esvaziar. */
  async drain(timeoutMs = 30_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      this.kick();
      await this.loop;
      const pending = await this.prisma.staffAccessMessage.count({ where: { status: { in: ['QUEUED', 'SENDING'] } } });
      if (pending === 0) return;
      if (Date.now() > deadline) throw new Error('A fila de acessos não esvaziou a tempo.');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  /** SENDING parado há mais de 2 min vira FAILED (o processo caiu no meio do envio). */
  async recoverInterrupted(): Promise<void> {
    try {
      await this.prisma.staffAccessMessage.updateMany({
        where: { status: 'SENDING', startedAt: { lt: new Date(Date.now() - STALE_SENDING_MS) } },
        data: { status: 'FAILED', error: MSG_INTERRUPTED, finishedAt: new Date() },
      });
    } catch (error) {
      this.logger.warn(`Falha ao recuperar envios interrompidos: ${error instanceof Error ? error.name : 'erro'}`);
    }
  }

  private async run(): Promise<void> {
    let first = true;
    while (!this.stopped) {
      if (!first) {
        const queued = await this.prisma.staffAccessMessage.count({ where: { status: 'QUEUED' } });
        if (queued === 0) return;
        await this.pause();
        if (this.stopped) return;
      }
      const message = await this.reserve();
      if (!message) return;
      first = false;
      await this.process(message);
    }
  }

  private async reserve(): Promise<StaffAccessMessage | null> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "staff_access_messages" SET "status" = 'SENDING', "started_at" = now()
      WHERE "id" = (
        SELECT "id" FROM "staff_access_messages" WHERE "status" = 'QUEUED'
        ORDER BY "created_at" LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      RETURNING "id"`;
    const id = rows[0]?.id;
    return id ? this.prisma.staffAccessMessage.findUnique({ where: { id } }) : null;
  }

  private pause(): Promise<void> {
    const { WHATSAPP_SEND_INTERVAL_MIN_MS: min, WHATSAPP_SEND_INTERVAL_MAX_MS: max } = this.config.env;
    const ms = Math.round(min + Math.random() * Math.max(0, max - min));
    if (ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(done, ms);
      this.wake = done;
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
    }).then(() => {
      this.wake = null;
    });
  }

  private async finish(id: string, status: 'SENT' | 'FAILED', error: string | null): Promise<void> {
    await this.prisma.staffAccessMessage.update({
      where: { id },
      data: { status, error: error ? sanitizeError(error) : null, finishedAt: new Date() },
    });
  }

  private async process(message: StaffAccessMessage): Promise<void> {
    const auditActor = async () => {
      const requester = message.requestedById
        ? await this.prisma.user.findUnique({ where: { id: message.requestedById }, select: { id: true, roles: true, name: true } })
        : null;
      return requester ? { userId: requester.id, roles: requester.roles, label: requester.name } : { label: 'sistema' };
    };
    const failed = async (error: string): Promise<void> => {
      await this.finish(message.id, 'FAILED', error);
      await this.audit.record({
        action: 'user.access_message.failed',
        outcome: 'FAILURE',
        actor: await auditActor(),
        entityType: 'user',
        entityId: message.userId,
      });
    };

    const user = await this.prisma.user.findUnique({ where: { id: message.userId } });
    if (!user) return failed('Pessoa não encontrada.');
    if ((user.status !== 'ACTIVE' && user.status !== 'INVITED') || !user.whatsapp) {
      return failed('Não enviado: a pessoa está bloqueada, desativada ou sem WhatsApp.');
    }
    const resolved = await this.connection.resolve();
    if (!resolved) {
      await failed('WhatsApp não configurado.');
      await this.failQueued('WhatsApp não configurado.');
      return;
    }

    let issued;
    try {
      issued = await this.prisma.$transaction(async (tx) => {
        const link = await this.invites.issue(user, message.requestedById, tx);
        await tx.staffAccessMessage.update({ where: { id: message.id }, data: { inviteId: link.inviteId } });
        await this.audit.record(
          {
            action: 'user.invited',
            outcome: 'SUCCESS',
            actor: await auditActor(),
            entityType: 'user',
            entityId: user.id,
            metadata: { channel: 'whatsapp', expiresAt: link.expiresAt.toISOString() },
          },
          tx,
        );
        return link;
      });
    } catch (error) {
      return failed(error instanceof AppException ? error.message : 'Não foi possível gerar o convite. Tente de novo.');
    }

    try {
      await sendText(resolved.conn, user.whatsapp, issued.message);
    } catch (error) {
      if (error instanceof UazapiError && error.kind === 'timeout') {
        return failed(MSG_TIMEOUT);
      }
      // Falha definitiva: o link nunca chegou, então o convite novo não deve ficar aberto.
      await this.prisma.staffInvite.updateMany({
        where: { id: issued.inviteId, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const text = error instanceof UazapiError ? error.message : 'Erro inesperado ao enviar.';
      await failed(text);
      const fatal = fatalReason(error);
      if (fatal) await this.failQueued(`Não enviado: ${fatal}`);
      return;
    }
    await this.finish(message.id, 'SENT', null);
    await this.audit.record({
      action: 'user.access_message.sent',
      outcome: 'SUCCESS',
      actor: await auditActor(),
      entityType: 'user',
      entityId: user.id,
    });
  }

  private async failQueued(reason: string): Promise<void> {
    await this.prisma.staffAccessMessage.updateMany({
      where: { status: 'QUEUED' },
      data: { status: 'FAILED', error: sanitizeError(reason), finishedAt: new Date() },
    });
  }

  private present(row: StaffAccessMessage): AccessMessage {
    return {
      id: row.id,
      userId: row.userId,
      status: row.status,
      error: row.error,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    };
  }
}
