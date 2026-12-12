import { CSRF_HEADER, type SessionResponse } from '@credenciador/shared';
import request from 'supertest';
import type { TestApp } from './app.js';

type Agent = ReturnType<typeof request.agent>;
type Req = ReturnType<Agent['get']>;

/**
 * Cliente HTTP autenticado: mantém o cookie de sessão e envia X-CSRF-Token automaticamente nos métodos
 * não seguros. Cada método devolve o `Test` do supertest (encadeie `.send(...)`, `.expect(...)`).
 */
export interface TestClient {
  session: SessionResponse;
  csrfToken: string;
  get(url: string): Req;
  post(url: string): Req;
  put(url: string): Req;
  patch(url: string): Req;
  delete(url: string): Req;
  /** Agente bruto do supertest (para casos especiais, como omitir o CSRF de propósito). */
  agent: Agent;
}

export interface Credentials {
  identifier: string;
  password: string;
}

export const API = '/api/v1';

/** Faz login pela API real e devolve o cliente autenticado. Falha o teste se o login não retornar 200. */
export async function loginAs(ctx: TestApp, credentials: Credentials): Promise<TestClient> {
  const agent = request.agent(ctx.server);
  const response = await agent.post(`${API}/auth/login`).send(credentials);
  if (response.status !== 200) {
    throw new Error(`loginAs falhou: HTTP ${response.status} ${JSON.stringify(response.body)}`);
  }
  const session = response.body as SessionResponse;
  const withCsrf = (req: Req): Req => req.set(CSRF_HEADER, session.csrfToken);
  const url = (path: string): string => (path.startsWith('/api/') ? path : `${API}${path}`);
  return {
    session,
    csrfToken: session.csrfToken,
    agent,
    get: (path) => agent.get(url(path)),
    post: (path) => withCsrf(agent.post(url(path))),
    put: (path) => withCsrf(agent.put(url(path))),
    patch: (path) => withCsrf(agent.patch(url(path))),
    delete: (path) => withCsrf(agent.delete(url(path))),
  };
}

/** Requisição anônima (sem cookie) ao app de teste. Caminhos relativos ganham o prefixo /api/v1. */
export function anonymous(ctx: TestApp) {
  const url = (path: string): string => (path.startsWith('/api/') ? path : `${API}${path}`);
  return {
    get: (path: string) => request(ctx.server).get(url(path)),
    post: (path: string) => request(ctx.server).post(url(path)),
    put: (path: string) => request(ctx.server).put(url(path)),
    patch: (path: string) => request(ctx.server).patch(url(path)),
    delete: (path: string) => request(ctx.server).delete(url(path)),
  };
}
