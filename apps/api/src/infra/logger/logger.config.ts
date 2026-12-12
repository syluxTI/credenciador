import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import type { Env } from '../../config/env.js';

export const REQUEST_ID_HEADER = 'x-request-id';
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

const SENSITIVE_FIELDS = [
  'password',
  'passwordHash',
  'passwordConfirmation',
  'currentPassword',
  'newPassword',
  'token',
  'flowToken',
  'csrfToken',
  'code',
  'payload',
  'qrPayload',
  'shortCode',
  'document',
  'secret',
];

/**
 * Caminhos censurados em TODO log (formato `redact` do pino). Os curingas cobrem até 3 níveis de aninhamento;
 * a regra de ouro continua sendo não logar corpos de requisição.
 */
export const REDACT_PATHS: string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'req.headers["x-csrf-token"]',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'req.body',
  ...SENSITIVE_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`, `*.*.*.${field}`]),
];

/**
 * URL registrada no log: SEM query string (docs/04 §8.8) — `q`/`search` carregam nome, documento ou código do
 * cliente. Também descarta o fragmento. Corpos de requisição nunca são registrados (`req.body` é redigido).
 */
export function sanitizeLogUrl(url: string | undefined): string | undefined {
  return typeof url === 'string' ? (url.split(/[?#]/)[0] ?? url) : undefined;
}

/** Gera/propaga o requestId: reaproveita o X-Request-Id do proxy se tiver formato seguro. */
export function generateRequestId(req: IncomingMessage, res: ServerResponse): string {
  const incoming = req.headers[REQUEST_ID_HEADER];
  const id = typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader(REQUEST_ID_HEADER, id);
  return id;
}

export function buildLoggerParams(env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>): Params {
  const options: Options = {
    level: env.LOG_LEVEL,
    genReqId: generateRequestId,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    // Logs da aplicação durante a requisição carregam só o `reqId`, não o objeto `req` inteiro.
    quietReqLogger: true,
    serializers: {
      // Sem query string no log (pode conter documento ou termo de busca).
      req: (req: { id?: string; method?: string; url?: string }) => ({
        id: req.id,
        method: req.method,
        url: sanitizeLogUrl(req.url),
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
    autoLogging: { ignore: (req: IncomingMessage) => (req.url ?? '').startsWith('/api/v1/health') },
    ...(env.NODE_ENV === 'development' && process.stdout.isTTY
      ? { transport: { target: 'pino-pretty', options: { singleLine: true, translateTime: 'HH:MM:ss' } } }
      : {}),
  };
  return { pinoHttp: options };
}
