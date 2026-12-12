import { Injectable } from '@nestjs/common';
import {
  fileUrl,
  maskDocument,
  maskEmail,
  onlyDigits,
  type LoginRequest,
  type SessionResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthContext } from '../../common/auth/auth.types.js';
import { getClientInfo } from '../../common/http/client-info.js';
import { AppConfig } from '../../config/app-config.js';
import type { Session, User } from '../../generated/prisma/client.js';
import { PasswordService } from '../../infra/password/password.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SessionService } from './session.service.js';

const GENERIC_LOGIN_ERROR = 'Dados de acesso inválidos.';
const LOCKED_MESSAGE = 'Muitas tentativas de acesso. Aguarde alguns minutos e tente novamente.';

export interface LoginResult {
  response: SessionResponse;
  /** Token opaco para o cookie (nunca vai no corpo da resposta). */
  token: string;
  expiresAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly rateLimit: RateLimitService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
  ) {}

  /**
   * Login (docs/05 §2): CPF, WhatsApp (com DDD) ou e-mail + senha. Com "@" é e-mail; senão só dígitos: 11 dígitos
   * podem ser CPF ou celular (a API tenta as duas formas e confere a senha de cada candidato).
   * Erro sempre genérico; bloqueio por identificador (hash) e por IP; verificação "fantasma" para tempo uniforme.
   */
  async login(input: LoginRequest, request: Request): Promise<LoginResult> {
    const { env } = this.config;
    const client = getClientInfo(request);
    const isEmail = input.identifier.includes('@');
    const normalized = isEmail ? input.identifier.trim().toLowerCase() : onlyDigits(input.identifier);
    const label = isEmail ? maskEmail(normalized) : maskDocument(normalized);

    // Três contadores de falhas (docs/04 §8.8): identificador+IP (estrito), identificador global (alto, contém
    // ataque distribuído) e IP (altíssimo, pensado para NAT de evento). Só falhas contam.
    const keys = this.loginKeys(normalized, client.ip ?? 'unknown');
    // Reserva atômica ANTES de verificar a senha: requisições paralelas não ganham palpites extras.
    // O par (identificador+IP) e o global do identificador são consumidos aqui; o IP (alto) só conta falhas.
    const window = env.LOGIN_WINDOW_MINUTES * 60;
    const [pairHit, ipBlock] = await Promise.all([
      this.rateLimit.consume(keys.pair, {
        limit: env.LOGIN_MAX_FAILURES,
        windowSeconds: window,
        blockSeconds: env.LOGIN_BLOCK_MINUTES * 60,
      }),
      this.rateLimit.isBlocked(keys.ip),
    ]);
    // O global do identificador só é consumido por tentativas que passaram do par (IP bloqueado não o esgota).
    const idHit =
      pairHit.allowed && !ipBlock.blocked
        ? await this.rateLimit.consume(keys.identifier, {
            limit: env.LOGIN_GLOBAL_MAX_FAILURES,
            windowSeconds: window,
            blockSeconds: env.LOGIN_BLOCK_MINUTES * 60,
          })
        : null;
    if (!pairHit.allowed || !idHit?.allowed || ipBlock.blocked) {
      const retryAfterSeconds = Math.max(
        pairHit.allowed ? 0 : pairHit.retryAfterSeconds,
        idHit && !idHit.allowed ? idHit.retryAfterSeconds : 0,
        ipBlock.retryAfterSeconds,
        1,
      );
      await this.audit.record({
        action: 'auth.login.failure',
        outcome: 'FAILURE',
        actor: { label },
        metadata: { reason: 'locked' },
        request,
      });
      throw new AppException('ACCOUNT_LOCKED', 429, LOCKED_MESSAGE, { retryAfterSeconds });
    }

    const candidates = await this.findCandidates(normalized, isEmail);
    let user: User | null = null;
    let pendingInvite: User | null = null;
    for (const candidate of candidates) {
      if (!candidate.passwordHash) {
        pendingInvite ??= candidate;
        continue;
      }
      if (await this.passwords.verify(candidate.passwordHash, input.password)) {
        user = candidate;
        break;
      }
    }
    if (!user && candidates.length === 0) await this.passwords.verifyPhantom(input.password);

    const failureActor = (target: User | null) =>
      target ? { userId: target.id, roles: target.roles, label: target.name } : { label };

    if (!user && pendingInvite) {
      await this.countIpFailure(keys.ip, window);
      await this.audit.record({
        action: 'auth.login.failure',
        outcome: 'FAILURE',
        actor: failureActor(pendingInvite),
        entityType: 'user',
        entityId: pendingInvite.id,
        metadata: { reason: 'pending_invite' },
        request,
      });
      throw new AppException(
        'ACCOUNT_PENDING_INVITE',
        403,
        'Seu acesso ainda não foi criado. Use o link do convite que o admin enviou pelo WhatsApp.',
      );
    }

    if (!user) {
      await this.countIpFailure(keys.ip, window);
      await this.audit.record({
        action: 'auth.login.failure',
        outcome: 'FAILURE',
        actor: { label },
        metadata: { reason: 'invalid_credentials' },
        request,
      });
      throw new AppException('INVALID_CREDENTIALS', 401, GENERIC_LOGIN_ERROR);
    }

    if (user.mustChangePassword && user.temporaryPasswordExpiresAt && user.temporaryPasswordExpiresAt <= new Date()) {
      // Senha inicial vencida: resposta idêntica à de credenciais inválidas.
      await this.countIpFailure(keys.ip, window);
      await this.audit.record({
        action: 'auth.login.failure',
        outcome: 'FAILURE',
        actor: failureActor(user),
        entityType: 'user',
        entityId: user.id,
        metadata: { reason: 'temporary_password_expired' },
        request,
      });
      throw new AppException('INVALID_CREDENTIALS', 401, GENERIC_LOGIN_ERROR);
    }

    if (user.status === 'BLOCKED' || user.status === 'DEACTIVATED') {
      // Só quem acertou a senha descobre o estado da conta.
      const blocked = user.status === 'BLOCKED';
      await this.audit.record({
        action: 'auth.login.failure',
        outcome: 'FAILURE',
        actor: failureActor(user),
        entityType: 'user',
        entityId: user.id,
        metadata: { reason: blocked ? 'account_blocked' : 'account_disabled' },
        request,
      });
      throw blocked
        ? new AppException('ACCOUNT_BLOCKED', 403, 'Seu acesso está bloqueado. Procure a organização do evento.')
        : new AppException('ACCOUNT_DISABLED', 403, 'Esta conta está desativada. Procure a organização do evento.');
    }

    await Promise.all([this.rateLimit.reset(keys.pair), this.rateLimit.reset(keys.identifier)]);
    const rehash = user.passwordHash && this.passwords.needsRehash(user.passwordHash)
      ? await this.passwords.hash(input.password)
      : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const result = await this.sessions.create({ userId: user.id, client }, tx);
      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date(), ...(rehash ? { passwordHash: rehash } : {}) },
      });
      await this.audit.record(
        {
          action: 'auth.login.success',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'user',
          entityId: user.id,
          metadata: { sessionId: result.session.id },
          request,
        },
        tx,
      );
      return result;
    });

    const response = this.buildSessionResponse(user, created.session);
    return { response, token: created.token, expiresAt: created.session.expiresAt };
  }

  /** Chaves dos contadores de falha de login. O par (identificador+IP) usa o identificador como prefixo. */
  private loginKeys(normalized: string, ip: string): { pair: string; identifier: string; ip: string } {
    return {
      pair: `${this.rateLimit.key('login:pair', normalized)}:${this.rateLimit.hash(ip)}`,
      identifier: this.rateLimit.key('login:id', normalized),
      ip: this.rateLimit.key('login:ip', ip),
    };
  }

  /**
   * Limpa os bloqueios de login da pessoa (todos os IPs e o contador global de cada identificador: CPF, WhatsApp
   * e e-mail). Usado ao reenviar convite/desbloquear. Devolve quantos contadores removeu.
   */
  async clearLoginLocks(userId: string): Promise<number> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { cpf: true, whatsapp: true, email: true },
    });
    if (!user) return 0;
    const identifiers = [
      user.cpf,
      user.whatsapp ? user.whatsapp.slice(2) : null,
      user.whatsapp,
      user.email?.trim().toLowerCase() ?? null,
    ].filter((value): value is string => !!value);
    let removed = 0;
    for (const normalized of identifiers) {
      const [pairs, global] = await Promise.all([
        this.rateLimit.resetPrefix(`${this.rateLimit.key('login:pair', normalized)}:`),
        this.rateLimit.resetPrefix(this.rateLimit.key('login:id', normalized)),
      ]);
      removed += pairs + global;
    }
    return removed;
  }

  /** Corpo de SessionResponse para o contexto de uma sessão já autenticada. */
  async currentSession(context: AuthContext): Promise<SessionResponse> {
    const { user, session } = context;
    const row = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { id: true, roles: true, name: true, displayName: true, photoFileId: true, mustChangePassword: true },
    });
    return this.buildSessionResponse(row, { id: session.id, expiresAt: session.expiresAt });
  }

  async logout(context: AuthContext, request: Request): Promise<void> {
    const { user, session } = context;
    await this.prisma.$transaction(async (tx) => {
      await this.sessions.revoke(session.id, 'logout', tx);
      await this.audit.record(
        {
          action: 'auth.logout',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: 'user',
          entityId: user.id,
          metadata: { sessionId: session.id },
          request,
        },
        tx,
      );
    });
  }

  /** Monta o SessionResponse (também usado pelo aceite do convite e pela troca de senha). */
  buildSessionResponse(
    user: Pick<User, 'id' | 'roles' | 'name' | 'displayName' | 'photoFileId' | 'mustChangePassword'>,
    session: Pick<Session, 'id' | 'expiresAt'>,
  ): SessionResponse {
    return {
      user: {
        id: user.id,
        roles: user.roles,
        name: user.name,
        displayName: user.displayName,
        firstName: user.displayName.split(' ')[0] ?? user.displayName,
        photoUrl: user.photoFileId ? fileUrl(user.photoFileId) : null,
        mustChangePassword: user.mustChangePassword,
      },
      csrfToken: this.sessions.csrfTokenFor(session.id),
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  /** Pessoas que podem ser o dono do identificador (11 dígitos = CPF ou celular sem DDI). */
  private async findCandidates(normalized: string, isEmail: boolean): Promise<User[]> {
    if (normalized.length === 0) return [];
    if (isEmail) {
      const found = await this.prisma.user.findFirst({ where: { email: normalized } });
      return found ? [found] : [];
    }
    const cpf = normalized.length === 11 ? [normalized] : [];
    const whatsapp = this.whatsappForms(normalized);
    if (cpf.length === 0 && whatsapp.length === 0) return [];
    return this.prisma.user.findMany({
      where: { OR: [...(cpf.length ? [{ cpf: { in: cpf } }] : []), ...(whatsapp.length ? [{ whatsapp: { in: whatsapp } }] : [])] },
    });
  }

  private whatsappForms(digits: string): string[] {
    if (digits.length === 10 || digits.length === 11) return [`55${digits}`];
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) return [digits];
    return [];
  }

  private countIpFailure(ipKey: string, windowSeconds: number): Promise<unknown> {
    const { env } = this.config;
    return this.rateLimit.consume(ipKey, {
      limit: env.LOGIN_IP_MAX_FAILURES,
      windowSeconds,
      blockSeconds: env.LOGIN_IP_BLOCK_MINUTES * 60,
    });
  }
}
