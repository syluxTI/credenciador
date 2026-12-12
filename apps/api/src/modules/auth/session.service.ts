import { Injectable } from '@nestjs/common';
import type { AuthContext } from '../../common/auth/auth.types.js';
import type { ClientInfo } from '../../common/http/client-info.js';
import { AppConfig } from '../../config/app-config.js';
import type { Session } from '../../generated/prisma/client.js';
import { CryptoService } from '../../infra/crypto/crypto.service.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';

/** Renovação deslizante no máximo 1x por minuto (evita escrita a cada requisição). */
export const SESSION_TOUCH_INTERVAL_MS = 60_000;

export type SessionRevokeReason =
  | 'logout'
  | 'password_changed'
  | 'access_reset'
  | 'user_deactivated'
  | 'user_blocked'
  | 'roles_changed'
  | 'invite_accepted'
  | 'revoked_by_user'
  | 'new_login';

export interface CreatedSession {
  /** Token opaco entregue ao cliente no cookie. Só o hash vai para o banco. */
  token: string;
  session: Session;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly config: AppConfig,
    private readonly realtime: RealtimeService,
  ) {}

  /** Duração da sessão da equipe (inatividade e limite absoluto), configurável. */
  ttl(): { idleMs: number; absoluteMs: number } {
    const { env } = this.config;
    const hour = 3_600_000;
    return { idleMs: env.SESSION_STAFF_IDLE_HOURS * hour, absoluteMs: env.SESSION_STAFF_ABSOLUTE_HOURS * hour };
  }

  /** Minutos até a sessão expirar de vez (limite absoluto); usado em avisos e testes. */
  static minutesUntilExpiry(expiresAt: Date, now: Date = new Date()): number {
    return Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 60_000));
  }

  /** Cria uma sessão NOVA (nunca reaproveita token: previne fixação). Aceita cliente de transação. */
  async create(
    input: { userId: string; client?: ClientInfo },
    tx: DbClient = this.prisma,
  ): Promise<CreatedSession> {
    const token = this.crypto.randomToken(32);
    const now = Date.now();
    const ttl = this.ttl();
    const session = await tx.session.create({
      data: {
        userId: input.userId,
        tokenHash: this.crypto.sha256Hex(token),
        lastSeenAt: new Date(now),
        idleExpiresAt: new Date(now + ttl.idleMs),
        expiresAt: new Date(now + ttl.absoluteMs),
        ip: input.client?.ip ?? null,
        userAgent: input.client?.userAgent ?? null,
      },
    });
    return { token, session };
  }

  /** Sessão ativa (não revogada, dentro dos dois prazos, usuário ativo) a partir do token do cookie. */
  async findActiveByToken(token: string): Promise<AuthContext | null> {
    const row = await this.prisma.session.findUnique({
      where: { tokenHash: this.crypto.sha256Hex(token) },
      include: { user: true },
    });
    if (!row) return null;
    const now = new Date();
    if (row.revokedAt || row.idleExpiresAt <= now || row.expiresAt <= now || row.user.status !== 'ACTIVE') return null;
    const { user } = row;
    return {
      user: {
        id: user.id,
        roles: user.roles,
        name: user.name,
        displayName: user.displayName,
        status: user.status,
        mustChangePassword: user.mustChangePassword,
        leaderId: user.leaderId,
      },
      session: {
        id: row.id,
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
        idleExpiresAt: row.idleExpiresAt,
      },
    };
  }

  /**
   * Renovação deslizante: estende a inatividade (sem passar do limite absoluto), no máximo 1x/min.
   * Recebe o contexto devolvido por findActiveByToken e o devolve atualizado.
   */
  async touch(context: AuthContext, now: Date = new Date()): Promise<AuthContext> {
    const { session, user } = context;
    const lastRenewal = session.idleExpiresAt.getTime() - this.ttl().idleMs;
    if (now.getTime() - lastRenewal < SESSION_TOUCH_INTERVAL_MS) return context;
    const idleExpiresAt = new Date(
      Math.min(now.getTime() + this.ttl().idleMs, session.expiresAt.getTime()),
    );
    await this.prisma.session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { lastSeenAt: now, idleExpiresAt },
    });
    return { user, session: { ...session, idleExpiresAt } };
  }

  async revoke(sessionId: string, reason: SessionRevokeReason, tx: DbClient = this.prisma): Promise<void> {
    await tx.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    this.realtime.closeSession(sessionId);
  }

  /** Encerra todas as sessões ativas do usuário (exceto, opcionalmente, uma). Devolve quantas encerrou. */
  async revokeAllForUser(
    userId: string,
    reason: SessionRevokeReason,
    exceptSessionId?: string,
    tx: DbClient = this.prisma,
  ): Promise<number> {
    const result = await tx.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return result.count;
  }

  /** Sessões ativas do usuário, mais recentes primeiro (tela "Meu perfil > sessões"). */
  listForUser(userId: string, tx: DbClient = this.prisma): Promise<Session[]> {
    const now = new Date();
    return tx.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now }, idleExpiresAt: { gt: now } },
      orderBy: { lastSeenAt: 'desc' },
    });
  }

  /** Token CSRF da sessão: HMAC do id da sessão com chave derivada de APP_SECRET. */
  csrfTokenFor(sessionId: string): string {
    return this.crypto.hmac('csrf', sessionId);
  }
}
