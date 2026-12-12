import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CSRF_HEADER } from '@credenciador/shared';
import type { Request } from 'express';
import { AppConfig } from '../../config/app-config.js';
import { safeEqual } from '../../infra/crypto/crypto.service.js';
import { SessionService } from '../../modules/auth/session.service.js';
import { AppException } from '../app-exception.js';
import { isPublic } from './session.guard.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_MESSAGE = 'Requisição recusada por segurança. Recarregue a página e tente novamente.';

/**
 * Métodos não seguros:
 *  1. Origin (e/ou Sec-Fetch-Site), quando presentes, precisam ser da APP_URL — inclusive em rotas públicas;
 *  2. rotas autenticadas exigem X-CSRF-Token = HMAC do id da sessão.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly allowedOrigins: Set<string>;
  /** Fora de produção, aceita a PWA aberta de outros aparelhos da rede local (ver isPrivateNetworkOrigin). */
  private readonly allowPrivateNetwork: boolean;
  private readonly appOrigin: string;

  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    config: AppConfig,
  ) {
    const extra = config.isProduction
      ? []
      : (config.env.CORS_ORIGINS ?? '')
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean);
    this.allowedOrigins = new Set([config.appOrigin, ...extra, ...loopbackAliases(config.appOrigin, config.isProduction)]);
    this.allowPrivateNetwork = !config.isProduction;
    this.appOrigin = config.appOrigin;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;

    const origin = req.headers['origin'];
    const fetchSite = req.headers['sec-fetch-site'];
    if (typeof origin === 'string') {
      const allowed =
        this.allowedOrigins.has(origin) ||
        (this.allowPrivateNetwork && isPrivateNetworkOrigin(origin, this.appOrigin));
      if (!allowed) throw csrfError();
    } else if (typeof fetchSite === 'string' && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      throw csrfError();
    }

    if (isPublic(this.reflector, context)) return true;
    const auth = req.auth;
    const header = req.headers[CSRF_HEADER];
    if (
      !auth ||
      typeof header !== 'string' ||
      !safeEqual(header, this.sessions.csrfTokenFor(auth.session.id))
    ) {
      throw csrfError();
    }
    return true;
  }
}

function csrfError(): AppException {
  return new AppException('CSRF_INVALID', 403, CSRF_MESSAGE);
}

/**
 * Fora de produção, "localhost" e "127.0.0.1" são o mesmo servidor de desenvolvimento: aceita os dois
 * apelidos de loopback da APP_URL (abrir a PWA por http://localhost:5173 não pode virar 403 CSRF_INVALID).
 */
function loopbackAliases(appOrigin: string, isProduction: boolean): string[] {
  if (isProduction) return [];
  const url = new URL(appOrigin);
  const twins: Record<string, string[]> = {
    localhost: ['127.0.0.1', '[::1]'],
    '127.0.0.1': ['localhost', '[::1]'],
    '[::1]': ['localhost', '127.0.0.1'],
  };
  return (twins[url.hostname] ?? []).map((host) => `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}`);
}

/**
 * Desenvolvimento em modo "rede" (Vite em 0.0.0.0): a PWA aberta em outro aparelho da rede local chega com
 * Origin = http://<ip-da-máquina>:<porta>. Aceita endereços privados (RFC 1918: 10/8, 172.16/12, 192.168/16)
 * e nomes .local (mDNS), com o MESMO protocolo da APP_URL e qualquer porta (5173 = modo de desenvolvimento,
 * 4173 = modo celular com o build empacotado). Nunca usado em produção.
 */
export function isPrivateNetworkOrigin(origin: string, appOrigin: string): boolean {
  let url: URL;
  let app: URL;
  try {
    url = new URL(origin);
    app = new URL(appOrigin);
  } catch {
    return false;
  }
  if (url.protocol !== app.protocol) return false;
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) return false;
  const host = url.hostname;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.local$/i.test(host)) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  if (ipv4.slice(1).some((part) => Number(part) > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
