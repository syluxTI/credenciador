import { Injectable } from '@nestjs/common';
import {
  buildWhatsappUrl,
  INVITE_INVALID_MESSAGE,
  INVITE_TTL_HOURS,
  type InviteAcceptRequest,
  type InviteInspectRequest,
  type InvitePreview,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import { getClientInfo } from '../../common/http/client-info.js';
import { AppConfig } from '../../config/app-config.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import type { User } from '../../generated/prisma/client.js';
import { CryptoService } from '../../infra/crypto/crypto.service.js';
import { PasswordService } from '../../infra/password/password.service.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { LoginResult } from './auth.service.js';
import { AuthService } from './auth.service.js';
import { SessionService } from './session.service.js';

export interface IssuedInvite {
  /** Id do registro do convite (staff_invites). */
  inviteId: string;
  /** Token em claro: aparece SÓ na resposta de criação/convite. Nunca vai para log nem listagem. */
  token: string;
  url: string;
  whatsappUrl: string | null;
  /** Texto pronto da mensagem (contém o link: nunca vai para log). */
  message: string;
  expiresAt: Date;
}

const HOUR_SECONDS = 3600;

/** Convite de primeiro acesso da equipe: uso único, 48 h, token no fragmento do link. */
@Injectable()
export class InviteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly config: AppConfig,
    private readonly rateLimit: RateLimitService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  /**
   * Gera um convite novo para a pessoa, revogando o aberto anterior (existe um índice único de convite aberto).
   * Roda dentro da transação do chamador. Pessoa bloqueada ou desativada não recebe convite.
   */
  async issue(user: Pick<User, 'id' | 'status' | 'displayName' | 'whatsapp'>, createdById: string | null, tx: DbClient): Promise<IssuedInvite> {
    if (user.status === 'BLOCKED' || user.status === 'DEACTIVATED') {
      throw new AppException('INVITE_NOT_ALLOWED', 409, 'Esta pessoa está bloqueada ou desativada. Reative antes de enviar o convite.');
    }
    const now = new Date();
    await tx.staffInvite.updateMany({
      where: { userId: user.id, usedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
    const token = this.crypto.randomToken(32);
    const expiresAt = new Date(now.getTime() + INVITE_TTL_HOURS * 3_600_000);
    const created = await tx.staffInvite.create({
      data: { userId: user.id, tokenHash: this.crypto.sha256Hex(token), expiresAt, createdById },
    });
    const url = `${this.config.env.APP_URL}/convite#${token}`;
    const firstName = user.displayName.split(' ')[0] ?? user.displayName;
    const message = `Oi, ${firstName}! Seu acesso ao ${this.config.env.APP_NAME} está pronto. Toque no link para criar sua senha e sua foto. O convite vale por ${INVITE_TTL_HOURS} horas e só pode ser usado uma vez: ${url}\n\nDepois, entre em ${this.config.env.APP_URL} com seu CPF, e-mail ou celular.`;
    return { inviteId: created.id, token, url, whatsappUrl: user.whatsapp ? buildWhatsappUrl(user.whatsapp, message) : null, message, expiresAt };
  }

  async inspect(input: InviteInspectRequest, request: Request): Promise<InvitePreview> {
    const tokenHash = this.crypto.sha256Hex(input.token);
    await this.limit(tokenHash, request);
    const invite = await this.findOpen(tokenHash);
    if (!invite) {
      await this.countIpFailure(request);
      throw this.invalid();
    }
    const event = await this.prisma.event.findFirst({ where: { isDefault: true }, select: { name: true } });
    const { user } = invite;
    return {
      firstName: user.displayName.split(' ')[0] ?? user.displayName,
      displayName: user.displayName,
      roles: user.roles,
      teamName: user.teamName,
      eventName: event?.name ?? null,
      replacesPassword: user.passwordHash !== null,
      expiresAt: invite.expiresAt.toISOString(),
    };
  }

  async accept(input: InviteAcceptRequest, request: Request): Promise<LoginResult> {
    const tokenHash = this.crypto.sha256Hex(input.token);
    await this.limit(tokenHash, request);
    const found = await this.findOpen(tokenHash);
    if (!found) {
      await this.countIpFailure(request);
      await this.rejected(request, 'invalid');
      throw this.invalid();
    }
    const { user } = found;
    this.passwords.validatePolicy(input.password, {
      email: user.email ?? undefined,
      document: user.cpf,
      name: user.name,
    });
    const passwordHash = await this.passwords.hash(input.password);
    const client = getClientInfo(request);

    const created = await this.prisma.$transaction(async (tx) => {
      // Consome o convite de forma atômica: só um aceite vence a corrida.
      const consumed = await tx.staffInvite.updateMany({
        where: { id: found.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1) throw this.invalid();
      const updated = await tx.user.updateMany({
        where: { id: user.id, status: { in: ['INVITED', 'ACTIVE'] } },
        data: {
          passwordHash,
          status: 'ACTIVE',
          passwordChangedAt: new Date(),
          mustChangePassword: false,
          temporaryPasswordExpiresAt: null,
          lastLoginAt: new Date(),
        },
      });
      if (updated.count !== 1) throw this.invalid();
      // Convite de redefinição: a senha nova substitui a anterior e derruba as demais sessões.
      await this.sessions.revokeAllForUser(user.id, 'invite_accepted', undefined, tx);
      const session = await this.sessions.create({ userId: user.id, client }, tx);
      await this.audit.record(
        {
          action: 'auth.invite.accepted',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'user',
          entityId: user.id,
          metadata: { replacedPassword: user.passwordHash !== null },
          request,
        },
        tx,
      );
      return session;
    });
    this.realtime.closeUser(user.id, created.session.id);

    const fresh = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    const response = this.auth.buildSessionResponse(fresh, created.session);
    return { response, token: created.token, expiresAt: created.session.expiresAt };
  }

  private findOpen(tokenHash: string) {
    return this.prisma.staffInvite.findFirst({
      where: {
        tokenHash,
        usedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: { in: ['INVITED', 'ACTIVE'] } },
      },
      include: { user: true },
    });
  }

  private invalid(): AppException {
    return new AppException('INVITE_INVALID', 410, INVITE_INVALID_MESSAGE);
  }

  private async rejected(request: Request, reason: string): Promise<void> {
    await this.audit.record({
      action: 'auth.invite.rejected',
      outcome: 'FAILURE',
      actor: { label: 'convite' },
      metadata: { reason },
      request,
    });
  }

  /** Limite por token (10/h). O limite por IP só conta convites inválidos, para não travar a equipe atrás do mesmo NAT. */
  private async limit(tokenHash: string, request: Request): Promise<void> {
    const { env } = this.config;
    const ip = getClientInfo(request).ip ?? 'unknown';
    const ipState = await this.rateLimit.isBlocked(this.rateLimit.key('invite:ip', ip));
    const byToken = await this.rateLimit.consume(this.rateLimit.key('invite:token', tokenHash), this.rule(env.INVITE_TOKEN_MAX_PER_HOUR));
    if (!byToken.allowed || ipState.blocked) {
      await this.rejected(request, 'rate_limited');
      throw this.tooMany(Math.max(byToken.retryAfterSeconds, ipState.retryAfterSeconds));
    }
  }

  private rule(limit: number) {
    return { limit, windowSeconds: HOUR_SECONDS, blockSeconds: HOUR_SECONDS };
  }

  private tooMany(retryAfterSeconds: number): AppException {
    return new AppException('RATE_LIMITED', 429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.', {
      retryAfterSeconds: Math.max(retryAfterSeconds, 1),
    });
  }

  private async countIpFailure(request: Request): Promise<void> {
    const ip = getClientInfo(request).ip ?? 'unknown';
    const result = await this.rateLimit.consume(this.rateLimit.key('invite:ip', ip), this.rule(this.config.env.INVITE_IP_MAX_PER_HOUR));
    if (!result.allowed) {
      await this.rejected(request, 'rate_limited');
      throw this.tooMany(result.retryAfterSeconds);
    }
  }
}
