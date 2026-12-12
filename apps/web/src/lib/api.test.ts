import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { errorBody, server } from '@/test/server';
import { ApiError, apiFetch, apiUpload, buildUrl, OUTDATED_CLIENT_EVENT, setCsrfToken, UNAUTHORIZED_EVENT } from './api';

describe('buildUrl', () => {
  it('prefixa /api/v1 e ignora valores vazios', () => {
    expect(buildUrl('/users', { page: 2, q: '', role: undefined, tags: ['a', 'b'] })).toBe(
      '/api/v1/users?page=2&tags=a&tags=b',
    );
  });
});

describe('apiFetch', () => {
  it('envia X-CSRF-Token em POST mas não em GET', async () => {
    const seen: Record<string, string | null> = {};
    server.use(
      http.get('*/api/v1/ping', ({ request }) => {
        seen['get'] = request.headers.get('x-csrf-token');
        return HttpResponse.json({ ok: true });
      }),
      http.post('*/api/v1/ping', async ({ request }) => {
        seen['post'] = request.headers.get('x-csrf-token');
        seen['body'] = JSON.stringify(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    setCsrfToken('abc123');
    await apiFetch('/ping');
    await apiFetch('/ping', { method: 'POST', body: { a: 1 } });
    expect(seen['get']).toBeNull();
    expect(seen['post']).toBe('abc123');
    expect(seen['body']).toBe('{"a":1}');
  });

  it('valida a resposta com o schema do contrato', async () => {
    server.use(http.get('*/api/v1/x', () => HttpResponse.json({ n: 'texto' })));
    const result = apiFetch('/x', { schema: z.object({ n: z.number() }) });
    await expect(result).rejects.toMatchObject({ code: 'UNKNOWN_ERROR' });
  });

  it('gravação confirmada (2xx) com resposta fora do formato não vira erro e avisa que o app está desatualizado', async () => {
    server.use(http.post('*/api/v1/x', () => HttpResponse.json({ n: 'texto', novo: true }, { status: 201 })));
    const outdated = vi.fn();
    window.addEventListener(OUTDATED_CLIENT_EVENT, outdated);
    const result = await apiFetch('/x', { method: 'POST', body: {}, schema: z.object({ n: z.number() }) });
    window.removeEventListener(OUTDATED_CLIENT_EVENT, outdated);
    expect(result).toEqual({ n: 'texto', novo: true });
    expect(outdated).toHaveBeenCalledTimes(1);
  });

  it('converte erro em ApiError tipado (status, code, retryAfterSeconds, meta, details)', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(
          errorBody(429, 'ACCOUNT_LOCKED', 'Bloqueado', {
            retryAfterSeconds: 120,
            meta: { attemptsRemaining: 0 },
            details: [{ path: 'password', message: 'inválida' }],
            requestId: 'r-1',
          }),
          { status: 429 },
        ),
      ),
    );
    const error = await apiFetch('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: 'ACCOUNT_LOCKED',
      message: 'Bloqueado',
      retryAfterSeconds: 120,
      meta: { attemptsRemaining: 0 },
      details: [{ path: 'password', message: 'inválida' }],
      requestId: 'r-1',
    });
  });

  it('401 dispara o evento global (e não dispara com skipUnauthorizedEvent)', async () => {
    server.use(
      http.get('*/api/v1/secret', () =>
        HttpResponse.json(errorBody(401, 'UNAUTHENTICATED', 'Expirou'), { status: 401 }),
      ),
    );
    const listener = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, listener);
    await expect(apiFetch('/secret')).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
    await expect(apiFetch('/secret', { skipUnauthorizedEvent: true })).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
    // por requisição: 'throw' lança o erro sem tratamento global (folha de reautenticação da porta)
    await expect(apiFetch('/secret', { onUnauthorized: 'throw' })).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
    await expect(apiFetch('/secret', { onUnauthorized: 'redirect' })).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(2);
    window.removeEventListener(UNAUTHORIZED_EVENT, listener);
  });

  it('resposta de erro sem corpo do contrato vira UNKNOWN_ERROR com mensagem amigável', async () => {
    server.use(
      http.get('*/api/v1/boom', () => new HttpResponse('<html>bad gateway</html>', { status: 502 })),
    );
    await expect(apiFetch('/boom')).rejects.toMatchObject({ status: 502, code: 'UNKNOWN_ERROR' });
  });

  it('falha de rede vira ApiError NETWORK_ERROR', async () => {
    server.use(http.get('*/api/v1/off', () => HttpResponse.error()));
    const error = await apiFetch('/off').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).isNetwork).toBe(true);
  });
});

describe('apiUpload', () => {
  it('envia multipart com CSRF e sem Content-Type JSON', async () => {
    let contentType: string | null = null;
    let csrf: string | null = null;
    server.use(
      http.post('*/api/v1/imports', ({ request }) => {
        contentType = request.headers.get('content-type');
        csrf = request.headers.get('x-csrf-token');
        return HttpResponse.json({ ok: true });
      }),
    );
    setCsrfToken('tok');
    const form = new FormData();
    form.append('file', new Blob(['a;b'], { type: 'text/csv' }), 'a.csv');
    await apiUpload('/imports', form);
    expect(contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(csrf).toBe('tok');
  });
});
