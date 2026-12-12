import { randomUUID } from 'node:crypto';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import {
  type ApiErrorBody,
  type ErrorCode,
  type FieldError,
  GENERIC_ERROR_MESSAGE,
} from '@credenciador/shared';
import type { Request, Response } from 'express';
import { ZodSerializationException, ZodValidationException } from 'nestjs-zod';
import { ZodError } from 'zod';
import { AppConfig } from '../../config/app-config.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AppException } from '../app-exception.js';
import { getRequestId } from '../http/client-info.js';

/** Erro do body-parser/http-errors (JSON malformado, corpo grande demais). */
interface HttpLikeError {
  status?: number;
  statusCode?: number;
  type?: string;
  expose?: boolean;
}

const STATUS_TO_CODE: Record<number, ErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'VALIDATION_ERROR',
  422: 'VALIDATION_ERROR',
  429: 'RATE_LIMITED',
};

const DEFAULT_MESSAGES = {
  VALIDATION_ERROR: 'Dados inválidos. Verifique as informações e tente novamente.',
  UNAUTHENTICATED: 'Sessão ausente ou expirada. Entre novamente.',
  FORBIDDEN: 'Você não tem permissão para acessar este recurso.',
  NOT_FOUND: 'Recurso não encontrado.',
  CONFLICT: 'Não foi possível concluir: já existe um registro com estes dados.',
  PAYLOAD_TOO_LARGE: 'O conteúdo enviado é grande demais.',
  RATE_LIMITED: 'Muitas requisições. Aguarde um instante e tente novamente.',
  INTERNAL_ERROR: GENERIC_ERROR_MESSAGE,
} as const;

/** Filtro GLOBAL: TODA resposta de erro sai como ApiErrorBody, com requestId. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly config: AppConfig) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request & { id?: unknown }>();
    const res = http.getResponse<Response>();
    // Erros do body-parser acontecem antes do middleware do pino: sem id ainda, gera um aqui.
    const header = res.getHeader('x-request-id');
    const requestId = getRequestId(req) ?? (typeof header === 'string' ? header : randomUUID());
    if (!res.headersSent && !res.getHeader('x-request-id')) res.setHeader('x-request-id', requestId);

    const body = this.toBody(exception, res);
    body.requestId = requestId;
    if (body.retryAfterSeconds !== undefined && !res.getHeader('Retry-After')) {
      res.setHeader('Retry-After', String(body.retryAfterSeconds));
    }
    if (res.headersSent) return;
    res.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown, res: Response): ApiErrorBody {
    if (exception instanceof AppException) {
      const { details, retryAfterSeconds, meta } = exception.extras;
      return {
        statusCode: exception.getStatus(),
        code: exception.code,
        message: exception.message,
        ...(details ? { details } : {}),
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
        ...(meta ? { meta } : {}),
      };
    }

    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError();
      const details: FieldError[] =
        zodError instanceof ZodError
          ? zodError.issues.map((issue) => ({
              path: issue.path.map(String).join('.'),
              message: issue.message,
            }))
          : [];
      return {
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: DEFAULT_MESSAGES.VALIDATION_ERROR,
        details,
      };
    }

    if (exception instanceof ZodSerializationException) {
      // Resposta fora do contrato = bug nosso. Detalhe só no log, nunca para o cliente.
      const zodError = exception.getZodError();
      this.logger.error(
        `Resposta fora do schema do contrato: ${zodError instanceof ZodError ? zodError.message : String(zodError)}`,
      );
      return this.internal();
    }

    if (exception instanceof ThrottlerException) {
      const header = Number(res.getHeader('Retry-After'));
      const retryAfterSeconds = Number.isFinite(header) && header > 0 ? Math.ceil(header) : 60;
      return {
        statusCode: 429,
        code: 'RATE_LIMITED',
        message: DEFAULT_MESSAGES.RATE_LIMITED,
        retryAfterSeconds,
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return { statusCode: 409, code: 'CONFLICT', message: DEFAULT_MESSAGES.CONFLICT };
      }
      if (exception.code === 'P2025') {
        return { statusCode: 404, code: 'NOT_FOUND', message: DEFAULT_MESSAGES.NOT_FOUND };
      }
      this.logger.error(`Erro do Prisma ${exception.code}: ${exception.message}`);
      return this.internal();
    }

    if (exception instanceof HttpException) return this.fromStatus(exception.getStatus());

    const httpLike = exception as HttpLikeError | null;
    const status = httpLike?.status ?? httpLike?.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500 && httpLike?.expose !== false) {
      if (httpLike?.type === 'entity.parse.failed') {
        return {
          statusCode: 422,
          code: 'VALIDATION_ERROR',
          message: 'O corpo da requisição não é um JSON válido.',
        };
      }
      return this.fromStatus(status);
    }

    this.logger.error(
      exception instanceof Error ? (exception.stack ?? exception.message) : String(exception),
    );
    return this.internal(exception);
  }

  private fromStatus(status: number): ApiErrorBody {
    if (status >= 500) return this.internal();
    const code = STATUS_TO_CODE[status] ?? 'FORBIDDEN';
    const message =
      code in DEFAULT_MESSAGES
        ? DEFAULT_MESSAGES[code as keyof typeof DEFAULT_MESSAGES]
        : GENERIC_ERROR_MESSAGE;
    // VALIDATION_ERROR é sempre 422 no contrato (400 do Nest/body-parser e 415 entram aqui).
    return { statusCode: code === 'VALIDATION_ERROR' ? 422 : status, code, message };
  }

  private internal(exception?: unknown): ApiErrorBody {
    const body: ApiErrorBody = { statusCode: 500, code: 'INTERNAL_ERROR', message: GENERIC_ERROR_MESSAGE };
    // Stack só no ambiente local de desenvolvimento (nunca em produção nem nos testes).
    if (
      exception instanceof Error &&
      !this.config.isProduction &&
      process.env['NODE_ENV'] === 'development'
    ) {
      body.meta = { stack: exception.stack };
    }
    return body;
  }
}
