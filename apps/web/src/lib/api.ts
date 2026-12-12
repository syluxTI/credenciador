import {
  apiErrorSchema,
  CSRF_HEADER,
  GENERIC_ERROR_MESSAGE,
  type ApiErrorBody,
  type ErrorCode,
} from '@credenciador/shared';
import type { ZodType } from 'zod';

export const API_PREFIX = '/api/v1';
/** Evento global disparado em window quando uma rota autenticada responde 401. */
export const UNAUTHORIZED_EVENT = 'credenciador:unauthorized';
/**
 * Resposta de sucesso fora do formato esperado: este aparelho roda uma versão antiga do app (a API já foi
 * atualizada). O UpdatePrompt ouve e busca/aplica a versão nova.
 */
export const OUTDATED_CLIENT_EVENT = 'credenciador:outdated-client';

export type ApiErrorCode = ErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR';

/** Erro de qualquer chamada à API, tipado pelo corpo de erro do contrato (`ApiErrorBody`). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: ApiErrorBody['details'];
  readonly retryAfterSeconds: number | undefined;
  readonly meta: ApiErrorBody['meta'];
  readonly requestId: string | undefined;

  constructor(init: {
    status: number;
    code: ApiErrorCode;
    message: string;
    details?: ApiErrorBody['details'];
    retryAfterSeconds?: number | undefined;
    meta?: ApiErrorBody['meta'];
    requestId?: string | undefined;
  }) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.details = init.details;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.meta = init.meta;
    this.requestId = init.requestId;
  }

  /** Falha de rede (sem resposta do servidor). */
  get isNetwork(): boolean {
    return this.code === 'NETWORK_ERROR';
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

// ── CSRF em memória (nunca em storage) ──────────────────────────────────────
let csrfToken: string | null = null;
export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}
export function getCsrfToken(): string | null {
  return csrfToken;
}

export type QueryValue =
  string | number | boolean | null | undefined | readonly (string | number | boolean)[];
export type QueryParams = Record<string, QueryValue>;
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiRequestOptions<T> {
  method?: HttpMethod;
  body?: unknown;
  query?: QueryParams;
  /** Schema Zod do contrato: valida a resposta (falha vira ApiError UNKNOWN_ERROR). */
  schema?: ZodType<T>;
  signal?: AbortSignal | undefined;
  /**
   * O que fazer num 401 (docs/04 §8.6): 'redirect' (padrão) dispara o evento global que limpa a sessão e leva ao
   * login; 'throw' só lança o ApiError — para telas que tratam a reautenticação sozinhas (ex.: folha de login
   * sobre o leitor da porta, sem perder a leitura pendente).
   */
  onUnauthorized?: 'redirect' | 'throw';
  /** Atalho antigo de `onUnauthorized: 'throw'` (login, leitura da sessão). */
  skipUnauthorizedEvent?: boolean;
  /**
   * Mantém a requisição viva mesmo se a página navegar logo em seguida (ex.: registrar o envio e abrir o WhatsApp
   * na própria janela do app instalado). Só para corpos pequenos.
   */
  keepalive?: boolean;
}

export function buildUrl(path: string, query?: QueryParams): string {
  const url = `${API_PREFIX}${path.startsWith('/') ? path : `/${path}`}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item));
    } else {
      params.append(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

const SAFE_METHODS = new Set<HttpMethod>(['GET']);

async function readError(response: Response): Promise<ApiError> {
  let parsed: ApiErrorBody | null;
  try {
    const result = apiErrorSchema.safeParse(await response.json());
    parsed = result.success ? result.data : null;
  } catch {
    parsed = null;
  }
  const retryHeader = Number(response.headers.get('retry-after'));
  return new ApiError({
    status: response.status,
    code: parsed?.code ?? 'UNKNOWN_ERROR',
    message: parsed?.message ?? GENERIC_ERROR_MESSAGE,
    details: parsed?.details,
    retryAfterSeconds:
      parsed?.retryAfterSeconds ??
      (Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : undefined),
    meta: parsed?.meta,
    requestId: parsed?.requestId,
  });
}

async function request<T>(
  path: string,
  init: RequestInit,
  method: HttpMethod,
  opts: ApiRequestOptions<T>,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (!SAFE_METHODS.has(method) && csrfToken) headers.set(CSRF_HEADER, csrfToken);

  let response: Response;
  try {
    response = await fetch(buildUrl(path, opts.query), {
      ...init,
      method,
      headers,
      credentials: 'same-origin',
      signal: opts.signal ?? null,
      ...(opts.keepalive ? { keepalive: true } : {}),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Não foi possível conectar ao servidor. Verifique sua conexão.',
    });
  }

  if (!response.ok) {
    const error = await readError(response);
    if (response.status === 401 && !opts.skipUnauthorizedEvent && opts.onUnauthorized !== 'throw') {
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: { path } }));
    }
    throw error;
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError({ status: response.status, code: 'UNKNOWN_ERROR', message: GENERIC_ERROR_MESSAGE });
  }
  if (opts.schema) {
    const result = opts.schema.safeParse(data);
    if (!result.success) {
      window.dispatchEvent(new CustomEvent(OUTDATED_CLIENT_EVENT, { detail: { path } }));
      // Gravação que a API CONFIRMOU (2xx) nunca vira "não registrado": devolve o corpo como veio. Só a leitura
      // (GET) falha, e o app se atualiza.
      if (!SAFE_METHODS.has(method)) return data as T;
      throw new ApiError({ status: response.status, code: 'UNKNOWN_ERROR', message: GENERIC_ERROR_MESSAGE });
    }
    return result.data;
  }
  return data as T;
}

/** Chamada JSON à API (`/api/v1` + path). Envia o cookie e, em métodos não seguros, o CSRF. */
export function apiFetch<T = unknown>(path: string, opts: ApiRequestOptions<T> = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const init: RequestInit = {};
  if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers = { 'Content-Type': 'application/json' };
  }
  return request<T>(path, init, method, opts);
}

/** Upload multipart (o navegador define o Content-Type com o boundary). POST por padrão; PUT em `PUT /profile/photo`. */
export function apiUpload<T = unknown>(
  path: string,
  form: FormData,
  opts: Omit<ApiRequestOptions<T>, 'body' | 'method'> & { method?: 'POST' | 'PUT' } = {},
): Promise<T> {
  const { method = 'POST', ...rest } = opts;
  return request<T>(path, { body: form }, method, rest);
}
