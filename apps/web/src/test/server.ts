import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { eventFixture, publicConfigFixture } from './fixtures';

export const API = '/api/v1';

/** Corpo de erro padrão da API (para handlers de teste). */
export function errorBody(
  statusCode: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
) {
  return { statusCode, code, message, ...extra };
}

/** Handlers base: sem sessão por padrão (401). Testes sobrescrevem com `server.use(...)`. */
export const baseHandlers = [
  http.get(`*${API}/auth/session`, () =>
    HttpResponse.json(errorBody(401, 'UNAUTHENTICATED', 'Sessão expirada.'), { status: 401 }),
  ),
  http.get(`*${API}/public/config`, () => HttpResponse.json(publicConfigFixture)),
  http.get(`*${API}/events/current`, () => HttpResponse.json(eventFixture)),
  http.get('http://127.0.0.1:17365/status', () => HttpResponse.error()),
];

export const server = setupServer(...baseHandlers);
