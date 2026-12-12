import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AppConfig } from '../../config/app-config.js';
import { AccessLogService } from '../../core/access-log/access-log.service.js';
import { describeDevice } from '../../modules/profile/device.js';
import { SessionService } from '../../modules/auth/session.service.js';
import { AppException } from '../app-exception.js';
import { IS_PUBLIC_KEY } from '../decorators/index.js';
import { clearSessionCookie, readSessionCookie } from '../http/cookies.js';

/** Cookie -> sessions.token_hash; pessoa ativa; prazos; renovação deslizante; registro de acesso do dia. Rotas @Public() passam direto. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly config: AppConfig,
    private readonly accessLog: AccessLogService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (isPublic(this.reflector, context)) return true;
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const token = readSessionCookie(this.config, req);
    const found = token ? await this.sessions.findActiveByToken(token) : null;
    if (!found) {
      if (token) clearSessionCookie(this.config, http.getResponse<Response>());
      throw new AppException('UNAUTHENTICATED', 401, 'Sessão ausente ou expirada. Entre novamente.');
    }
    req.auth = await this.sessions.touch(found);
    // Diária: 1 escrita por pessoa/dia (cache em memória).
    await this.accessLog.touch(found.user.id, describeDevice(req.headers['user-agent'] ?? null));
    return true;
  }
}

export function isPublic(reflector: Reflector, context: ExecutionContext): boolean {
  return (
    reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) === true
  );
}
