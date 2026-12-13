import {
  apiErrorSchema,
  CSRF_HEADER,
  GENERIC_ERROR_MESSAGE,
  type ApiErrorBody,
  type ErrorCode,
} from '@credenciador/shared';
import type { ZodType } from 'zod';
import { atenderLocal, ErroLocal } from './local';

export const API_PREFIX = '/api/v1';

/**
 * VITRINE: no app, toda chamada é atendida pelo backend local (localStorage) — nada de API,
 * Postgres, Docker ou serviço externo sai do aparelho.
 *
 * Nos testes o desvio fica desligado de propósito: a suíte do pacote valida o contrato de rede
 * de verdade, com msw interceptando o fetch. Assim a vitrine não toca em nada e o contrato
 * continua coberto. Para o app voltar a falar com a API, troque este valor para `false`.
 */
export const LOCAL_ONLY = !import.meta.env.VITEST;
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

/** Normaliza a query para o atendedor local (mesmas regras de buildUrl). */
function paraQueryPlana(query: QueryParams | undefined): Record<string, string> {
  const saida: Record<string, string> = {};
  if (!query) return saida;
  for (const [chave, valor] of Object.entries(query)) {
    if (valor === undefined || valor === null || valor === '') continue;
    saida[chave] = Array.isArray(valor) ? valor.map(String).join(',') : String(valor);
  }
  return saida;
}

/**
 * Atendimento local (vitrine): a chamada é resolvida pelo backend em localStorage, sem rede.
 * O corpo e a query chegam já desserializados; o resto do fluxo (schema, 401, 204) é o mesmo.
 */
async function requestLocal<T>(
  path: string,
  method: HttpMethod,
  body: unknown,
  form: FormData | null,
  opts: ApiRequestOptions<T>,
): Promise<T> {
  // Mantém o comportamento assíncrono de antes: nenhuma tela assume resposta sincrônica.
  await Promise.resolve();
  if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  let resposta: { status: number; data: unknown };
  try {
    resposta = atenderLocal({ path, method, query: paraQueryPlana(opts.query), body, form });
  } catch (cause) {
    if (cause instanceof ErroLocal) {
      if (cause.status === 401 && !opts.skipUnauthorizedEvent && opts.onUnauthorized !== 'throw') {
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: { path } }));
      }
      throw new ApiError({
        status: cause.status,
        code: cause.code,
        message: cause.message,
        ...(cause.details ? { details: cause.details } : {}),
      });
    }
    throw new ApiError({ status: 500, code: 'INTERNAL_ERROR', message: GENERIC_ERROR_MESSAGE });
  }

  if (resposta.status === 204 || resposta.data === undefined) return undefined as T;
  if (opts.schema) {
    const result = opts.schema.safeParse(resposta.data);
    if (!result.success) {
      window.dispatchEvent(new CustomEvent(OUTDATED_CLIENT_EVENT, { detail: { path } }));
      if (!SAFE_METHODS.has(method)) return resposta.data as T;
      throw new ApiError({ status: resposta.status, code: 'UNKNOWN_ERROR', message: GENERIC_ERROR_MESSAGE });
    }
    return result.data;
  }
  return resposta.data as T;
}

async function request<T>(
  path: string,
  init: RequestInit,
  method: HttpMethod,
  opts: ApiRequestOptions<T>,
  body?: unknown,
  form?: FormData | null,
): Promise<T> {
  if (LOCAL_ONLY) return requestLocal<T>(path, method, body, form ?? null, opts);

  /*
   * CAMINHO DE REDE REAL — não roda no app da vitrine, porque LOCAL_ONLY desvia tudo acima.
   * Fica aqui como código vivo, e não comentado, por um motivo concreto: é ele que os 526 testes
   * do pacote exercitam (com msw interceptando o fetch). Comentado, o contrato deixaria de ser
   * testado. Para voltar a falar com a API de verdade, troque LOCAL_ONLY para false.
   */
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
  return request<T>(path, init, method, opts, opts.body, null);
}

/** Upload multipart (o navegador define o Content-Type com o boundary). POST por padrão; PUT em `PUT /profile/photo`. */
export function apiUpload<T = unknown>(
  path: string,
  form: FormData,
  opts: Omit<ApiRequestOptions<T>, 'body' | 'method'> & { method?: 'POST' | 'PUT' } = {},
): Promise<T> {
  const { method = 'POST', ...rest } = opts;
  return request<T>(path, { body: form }, method, rest, undefined, form);
}
