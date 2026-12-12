import { Injectable } from '@nestjs/common';
import {
  fileUrl,
  maskDocument,
  type ChangePasswordRequest,
  type Profile,
  type RevokeOtherSessionsResponse,
  type SessionListResponse,
  type SessionResponse,
  type UpdatePreferencesRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthContext } from '../../common/auth/auth.types.js';
import { getClientInfo } from '../../common/http/client-info.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import type { User } from '../../generated/prisma/client.js';
import { PasswordService } from '../../infra/password/password.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthService } from '../auth/auth.service.js';
import { FilesService } from '../files/files.service.js';
import { SessionService } from '../auth/session.service.js';
import { describeDevice } from './device.js';

type UserWithLeader = User & { leader: { id: string; displayName: string } | null };

@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
    private readonly rateLimit: RateLimitService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly realtime: RealtimeService,
  ) {}

  async get(context: AuthContext): Promise<Profile> {
    return this.toProfile(await this.load(context.user.id));
  }

  /** Preferências de aviso (tela Avisos): valem para o push de venda e de marco. */
  async updatePreferences(context: AuthContext, input: UpdatePreferencesRequest, request: Request): Promise<Profile> {
    const { user } = context;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          ...(input.notifyEachSale !== undefined ? { notifyEachSale: input.notifyEachSale } : {}),
          ...(input.notifyMilestone !== undefined ? { notifyMilestone: input.notifyMilestone } : {}),
        },
      });
      await this.audit.record(
        {
          action: 'profile.updated',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'user',
          entityId: user.id,
          metadata: { fields: Object.keys(input).filter((key) => (input as Record<string, unknown>)[key] !== undefined) },
          request,
        },
        tx,
      );
    });
    return this.toProfile(await this.load(user.id));
  }

  /** Troca a foto (a antiga é apagada do banco). O arquivo é conferido pela assinatura (JPEG, PNG ou WebP). */
  async setPhoto(context: AuthContext, buffer: Buffer, request: Request): Promise<Profile> {
    const { user } = context;
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { photoFileId: true } });
      const stored = await this.files.store({ buffer, purpose: 'USER_PHOTO', uploadedById: user.id }, tx);
      await tx.user.update({ where: { id: user.id }, data: { photoFileId: stored.id } });
      if (before.photoFileId && before.photoFileId !== stored.id) {
        await tx.storedFile.deleteMany({ where: { id: before.photoFileId, purpose: 'USER_PHOTO' } });
      }
      await this.audit.record(
        {
          action: 'profile.photo_updated',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'user',
          entityId: user.id,
          metadata: { removed: false },
          request,
        },
        tx,
      );
    });
    return this.toProfile(await this.load(user.id));
  }

  async removePhoto(context: AuthContext, request: Request): Promise<Profile> {
    const { user } = context;
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { photoFileId: true } });
      await tx.user.update({ where: { id: user.id }, data: { photoFileId: null } });
      if (before.photoFileId) await tx.storedFile.deleteMany({ where: { id: before.photoFileId, purpose: 'USER_PHOTO' } });
      await this.audit.record(
        {
          action: 'profile.photo_updated',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'user',
          entityId: user.id,
          metadata: { removed: true },
          request,
        },
        tx,
      );
    });
    return this.toProfile(await this.load(user.id));
  }

  async changePassword(
    context: AuthContext,
    input: ChangePasswordRequest,
    request: Request,
  ): Promise<{ response: SessionResponse; token: string; expiresAt: Date }> {
    const client = getClientInfo(request);
    const full = await this.load(context.user.id);
    const key = this.rateLimit.key('pwchange:user', full.id);
    const block = await this.rateLimit.isBlocked(key);
    if (block.blocked) throw this.locked(block.retryAfterSeconds);

    if (!full.passwordHash || !(await this.passwords.verify(full.passwordHash, input.currentPassword))) {
      const hit = await this.rateLimit.consume(key, { limit: 5, windowSeconds: 15 * 60, blockSeconds: 15 * 60 });
      await this.audit.record({
        action: 'auth.password.changed',
        outcome: 'FAILURE',
        actor: { userId: full.id, roles: full.roles, label: full.name },
        entityType: 'user',
        entityId: full.id,
        metadata: { reason: 'current_password_invalid' },
        request,
      });
      if (hit.blocked) throw this.locked(hit.retryAfterSeconds);
      throw new AppException('CURRENT_PASSWORD_INVALID', 400, 'A senha atual não confere.');
    }

    this.passwords.validatePolicy(input.newPassword, {
      email: full.email ?? undefined,
      document: full.cpf,
      name: full.name,
    });
    const passwordHash = await this.passwords.hash(input.newPassword);

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: full.id },
        data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false, temporaryPasswordExpiresAt: null },
      });
      // Encerra TODAS (inclusive a atual) e abre uma sessão nova: rotação contra fixação de sessão.
      const revoked = await this.sessions.revokeAllForUser(full.id, 'password_changed', undefined, tx);
      const session = await this.sessions.create({ userId: full.id, client }, tx);
      await this.audit.record(
        {
          action: 'auth.password.changed',
          outcome: 'SUCCESS',
          actor: { userId: full.id, roles: full.roles, label: full.name },
          entityType: 'user',
          entityId: full.id,
          metadata: { sessionsRevoked: revoked },
          request,
        },
        tx,
      );
      return session;
    });
    await this.rateLimit.reset(key);
    this.realtime.closeUser(full.id, created.session.id);

    const response = this.auth.buildSessionResponse({ ...full, mustChangePassword: false }, created.session);
    return { response, token: created.token, expiresAt: created.session.expiresAt };
  }

  async listSessions(context: AuthContext): Promise<SessionListResponse> {
    const rows = await this.sessions.listForUser(context.user.id);
    return {
      items: rows.map((row) => ({
        id: row.id,
        current: row.id === context.session.id,
        device: describeDevice(row.userAgent),
        ip: row.ip,
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      })),
    };
  }

  /** Só as sessões do próprio usuário; devolve true se a encerrada era a atual. */
  async revokeSession(context: AuthContext, sessionId: string, request: Request): Promise<boolean> {
    const { user } = context;
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.session.updateMany({
        where: { id: sessionId, userId: user.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'revoked_by_user' },
      });
      if (result.count === 0) throw new AppException('NOT_FOUND', 404, 'Sessão não encontrada.');
      await this.audit.record(
        {
          action: 'auth.session.revoked',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'session',
          entityId: sessionId,
          request,
        },
        tx,
      );
    });
    return sessionId === context.session.id;
  }

  async revokeOthers(context: AuthContext, request: Request): Promise<RevokeOtherSessionsResponse> {
    const { user, session } = context;
    const revoked = await this.prisma.$transaction(async (tx) => {
      const count = await this.sessions.revokeAllForUser(user.id, 'revoked_by_user', session.id, tx);
      this.realtime.closeUser(user.id, session.id);
      await this.audit.record(
        {
          action: 'auth.session.revoked',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'user',
          entityId: user.id,
          metadata: { scope: 'others', count },
          request,
        },
        tx,
      );
      return count;
    });
    return { revoked };
  }

  private async load(userId: string): Promise<UserWithLeader> {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { leader: { select: { id: true, displayName: true } } },
    });
  }

  private toProfile(user: UserWithLeader): Profile {
    return {
      id: user.id,
      roles: user.roles,
      status: user.status,
      name: user.name,
      displayName: user.displayName,
      firstName: user.displayName.split(' ')[0] ?? user.displayName,
      cpfMasked: user.cpf ? maskDocument(user.cpf) : null,
      whatsapp: user.whatsapp,
      email: user.email,
      photoUrl: user.photoFileId ? fileUrl(user.photoFileId) : null,
      teamName: user.teamName,
      leader: user.leader,
      preferences: { notifyEachSale: user.notifyEachSale, notifyMilestone: user.notifyMilestone },
      mustChangePassword: user.mustChangePassword,
      passwordChangedAt: user.passwordChangedAt?.toISOString() ?? null,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
    };
  }

  private locked(retryAfterSeconds: number): AppException {
    return new AppException('ACCOUNT_LOCKED', 429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.', {
      retryAfterSeconds,
    });
  }
}
