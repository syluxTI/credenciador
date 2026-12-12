import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Request } from 'express';
import { AppConfig } from '../../config/app-config.js';

/**
 * Limite geral (em memória, por réplica): 300/min por IP anônimo, 900/min por sessão.
 * Como o guard roda ANTES da validação da sessão, o cookie só serve para separar o balde; um segundo limiter
 * ("teto por IP") impede que cookies inventados criem baldes infinitos para escapar do limite por IP.
 */
export function buildThrottlerOptions(config: AppConfig): ThrottlerModuleOptions {
  const { env } = config;
  const cookieName = config.sessionCookieName;
  const sessionTracker = (req: Record<string, unknown>): Promise<string> => {
    const request = req as unknown as Request;
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const token = cookies?.[cookieName];
    return Promise.resolve(
      typeof token === 'string' && token.length > 0
        ? `session:${createHash('sha256').update(token).digest('hex').slice(0, 24)}`
        : `ip:${request.ip ?? 'unknown'}`,
    );
  };
  return {
    throttlers: [
      {
        name: 'default',
        ttl: 60_000,
        limit: (context) => {
          const req = context.switchToHttp().getRequest<Request>();
          const cookies = req.cookies as Record<string, unknown> | undefined;
          return typeof cookies?.[cookieName] === 'string'
            ? env.THROTTLE_USER_PER_MINUTE
            : env.THROTTLE_ANON_PER_MINUTE;
        },
        getTracker: sessionTracker,
      },
      {
        name: 'ip-ceiling',
        ttl: 60_000,
        limit: env.THROTTLE_IP_CEILING_PER_MINUTE,
        getTracker: (req) => Promise.resolve(`ip:${(req as unknown as Request).ip ?? 'unknown'}`),
      },
    ],
  };
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {}
