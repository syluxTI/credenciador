import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { notify } from '@/design-system';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';

const user = userEvent.setup();
const iso = '2026-11-01T12:00:00.000Z';
const ID = (n: number) => `44444444-4444-4444-8444-44444444444${n}`;

const person = (n: number, over: Record<string, unknown> = {}) => ({
  id: ID(n),
  roles: ['SELLER'],
  status: 'ACTIVE',
  name: `Pessoa Número ${n}`,
  displayName: `Pessoa ${n}.`,
  cpf: '52998224725',
  whatsapp: '5521999990001',
  email: null,
  photoUrl: null,
  teamName: 'Time Teste',
  leader: null,
  pendingInviteExpiresAt: null,
  lastLoginAt: null,
  lastAccessMessage: null,
  createdAt: iso,
  updatedAt: iso,
  ...over,
});

const list = (items: unknown[]) => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
  totalPages: 1,
  counts: { active: items.length, invited: 0, blocked: 0, deactivated: 0 },
});

const overview = (over: Record<string, unknown> = {}) => ({
  configured: true,
  pendingTargets: 3,
  queue: { queued: 0, sending: 0 },
  last24h: { sent: 5, failed: 1 },
  ...over,
});

const connection = (over: Record<string, unknown> = {}) => ({
  configured: true,
  source: 'database',
  baseUrl: 'https://velha.uazapi.com',
  tokenHint: 'abcd',
  state: 'connected',
  connected: true,
  error: null,
  updatedAt: iso,
  ...over,
});

/** Estado da conexão e do envio em lote (mutável para os testes). */
function mockAccess(initial: { overview?: Record<string, unknown>; connection?: Record<string, unknown> } = {}) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  let current = overview(initial.overview);
  server.use(
    http.get(`*${API}/whatsapp/connection`, () => HttpResponse.json(connection(initial.connection))),
    http.get(`*${API}/users/access-messages`, () => HttpResponse.json(current)),
    http.post(`*${API}/users/access-messages/bulk`, async ({ request }) => {
      calls.push({ method: 'POST', url: new URL(request.url).pathname, body: await request.json() });
      current = overview({ ...current, pendingTargets: 0, queue: { queued: 3, sending: 0 } });
      return HttpResponse.json({ queued: 3, skipped: 0 });
    }),
    http.post(`*${API}/users/access-messages/cancel`, ({ request }) => {
      calls.push({ method: 'POST', url: new URL(request.url).pathname, body: null });
      current = overview({ ...current, queue: { queued: 0, sending: 0 } });
      return HttpResponse.json({ canceled: 2 });
    }),
  );
  return { calls, setOverview: (next: Record<string, unknown>) => (current = overview(next)) };
}

describe('Equipe: envio de acessos pelo WhatsApp (lote)', () => {
  it('mostra a contagem, exige dois passos e envia com ENVIAR', async () => {
    const { calls } = mockAccess();
    server.use(http.get(`*${API}/users`, () => HttpResponse.json(list([person(1)]))), http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })));
    renderApp({ route: '/painel/equipe', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Enviar acessos pelo WhatsApp' }));
    const sheet = await screen.findByRole('dialog', { name: 'Enviar acessos pelo WhatsApp' });
    expect(await within(sheet).findByText('3 pessoas vão receber')).toBeInTheDocument();
    expect(within(sheet).getByText(/liberadas, com WhatsApp, que ainda não entraram no HorsePass/)).toBeInTheDocument();
    expect(within(sheet).getByText('Conectado')).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Enviar para 3 pessoas' }));
    expect(calls).toHaveLength(0);
    await user.click(within(sheet).getByRole('button', { name: 'Confirmar envio' }));
    await waitFor(() => expect(calls).toEqual([expect.objectContaining({ url: `${API}/users/access-messages/bulk`, body: { confirm: 'ENVIAR' } })]));
  });

  it('sem WhatsApp configurado: aviso, instrução e envio desabilitado', async () => {
    mockAccess({ overview: { configured: false, pendingTargets: 0 }, connection: { configured: false, state: 'unconfigured', connected: false, baseUrl: null, tokenHint: null, source: null } });
    server.use(http.get(`*${API}/users`, () => HttpResponse.json(list([person(1)]))), http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })));
    renderApp({ route: '/painel/equipe', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Enviar acessos pelo WhatsApp' }));
    const sheet = await screen.findByRole('dialog', { name: 'Enviar acessos pelo WhatsApp' });
    expect(await within(sheet).findByText('Configure em Configurações > WhatsApp para enviar os acessos.')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Enviar para 0 pessoas' })).toBeDisabled();
  });

  it('cancela os envios que estão na fila', async () => {
    const { calls } = mockAccess({ overview: { queue: { queued: 2, sending: 0 } } });
    server.use(http.get(`*${API}/users`, () => HttpResponse.json(list([person(1)]))), http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })));
    renderApp({ route: '/painel/equipe', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Enviar acessos pelo WhatsApp' }));
    const sheet = await screen.findByRole('dialog', { name: 'Enviar acessos pelo WhatsApp' });
    await user.click(await within(sheet).findByRole('button', { name: 'Cancelar envios na fila' }));
    await waitFor(() => expect(calls).toEqual([expect.objectContaining({ url: `${API}/users/access-messages/cancel` })]));
  });
});

describe('Equipe: estado do último envio na lista', () => {
  it('mostra fila, envio em curso, enviado (dd/mm hh:mm no fuso do evento) e falha', async () => {
    mockAccess();
    server.use(
      http.get(`*${API}/users`, () =>
        HttpResponse.json(
          list([
            person(1, { lastAccessMessage: { status: 'QUEUED', at: iso, error: null } }),
            person(2, { lastAccessMessage: { status: 'SENDING', at: iso, error: null } }),
            person(3, { lastAccessMessage: { status: 'SENT', at: '2026-11-20T17:05:00.000Z', error: null } }),
            person(4, { lastAccessMessage: { status: 'FAILED', at: iso, error: 'Número inválido' } }),
          ]),
        ),
      ),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
    );
    renderApp({ route: '/painel/equipe', session: 'ADMIN' });
    expect(await screen.findByText('Acesso na fila')).toBeInTheDocument();
    expect(screen.getByText('Enviando acesso')).toBeInTheDocument();
    expect(screen.getByText('Acesso enviado 20/11 14:05')).toBeInTheDocument();
    expect(screen.getByText('Envio falhou')).toBeInTheDocument();
  });
});

describe('Ficha: envio de acesso pelo WhatsApp', () => {
  const detail = (over: Record<string, unknown> = {}) => ({
    ...person(1, over),
    accessDays: [],
    stats: { checkins: 0, paidOrders: 0, paidCents: 0 },
  });

  it('confirma antes de enviar e chama a rota da pessoa', async () => {
    mockAccess();
    let posted = false;
    server.use(
      http.get(`*${API}/users/${ID(1)}`, () => HttpResponse.json(detail())),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
      http.post(`*${API}/users/${ID(1)}/access-message`, () => {
        posted = true;
        return HttpResponse.json({ id: ID(9), userId: ID(1), status: 'QUEUED', error: null, createdAt: iso, finishedAt: null });
      }),
    );
    renderApp({ route: `/painel/equipe/${ID(1)}`, session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Enviar acesso pelo WhatsApp' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Gera um convite novo; o link anterior deixa de valer.')).toBeInTheDocument();
    expect(posted).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(posted).toBe(true));
  });

  it('desabilita com o motivo quando a pessoa está bloqueada', async () => {
    mockAccess();
    server.use(
      http.get(`*${API}/users/${ID(1)}`, () => HttpResponse.json(detail({ status: 'BLOCKED' }))),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
    );
    renderApp({ route: `/painel/equipe/${ID(1)}`, session: 'ADMIN' });
    expect(await screen.findByRole('button', { name: 'Enviar acesso pelo WhatsApp' })).toBeDisabled();
    expect(screen.getByText('Pessoa bloqueada: desbloqueie para enviar o acesso.')).toBeInTheDocument();
  });

  it('desabilita sem WhatsApp cadastrado e mostra o último envio com erro', async () => {
    mockAccess();
    server.use(
      http.get(`*${API}/users/${ID(1)}`, () =>
        HttpResponse.json(detail({ whatsapp: null, lastAccessMessage: { status: 'FAILED', at: iso, error: 'Número inválido' } })),
      ),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
    );
    renderApp({ route: `/painel/equipe/${ID(1)}`, session: 'ADMIN' });
    expect(await screen.findByRole('button', { name: 'Enviar acesso pelo WhatsApp' })).toBeDisabled();
    expect(screen.getByText('Sem WhatsApp cadastrado: edite a pessoa para informar o número.')).toBeInTheDocument();
    expect(screen.getByText('Número inválido')).toBeInTheDocument();
  });

  it('desabilita quando o WhatsApp não está configurado', async () => {
    mockAccess({ overview: { configured: false } });
    server.use(
      http.get(`*${API}/users/${ID(1)}`, () => HttpResponse.json(detail())),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
    );
    renderApp({ route: `/painel/equipe/${ID(1)}`, session: 'ADMIN' });
    expect(await screen.findByRole('button', { name: 'Enviar acesso pelo WhatsApp' })).toBeDisabled();
    expect(await screen.findByText('WhatsApp não configurado. Configure em Configurações > WhatsApp.')).toBeInTheDocument();
  });

  it('erro 409 da API aparece com a mensagem do servidor', async () => {
    mockAccess();
    server.use(
      http.get(`*${API}/users/${ID(1)}`, () => HttpResponse.json(detail())),
      http.get(`*${API}/users/leaders`, () => HttpResponse.json({ items: [] })),
      http.post(`*${API}/users/${ID(1)}/access-message`, () =>
        HttpResponse.json(errorBody(409, 'WHATSAPP_NOT_CONFIGURED', 'O WhatsApp não está conectado.'), { status: 409 }),
      ),
    );
    const error = vi.spyOn(notify, 'error').mockImplementation(() => 0);
    renderApp({ route: `/painel/equipe/${ID(1)}`, session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Enviar acesso pelo WhatsApp' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(error).toHaveBeenCalledWith('Não foi possível enviar o acesso', 'O WhatsApp não está conectado.'));
    error.mockRestore();
  });
});
