import type { NoticeItem } from '@credenciador/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';
import { noticeTime } from './notice-time';

const user = userEvent.setup();

const notice = (n: number, over: Partial<NoticeItem> = {}): NoticeItem => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0${String(n)}`,
  kind: 'SALE',
  title: null,
  body: `Aviso ${String(n)}`,
  author: null,
  sentAt: new Date().toISOString(),
  read: false,
  metadata: {},
  ...over,
});

const profile = {
  id: '22222222-2222-4222-8222-222222222223',
  roles: ['SELLER'],
  status: 'ACTIVE',
  name: 'Vera Vendedora',
  displayName: 'Vera V.',
  firstName: 'Vera',
  cpfMasked: '***.456.789-**',
  whatsapp: '5561998123344',
  email: 'vera@example.com',
  photoUrl: null,
  teamName: null,
  leader: null,
  preferences: { notifyEachSale: true, notifyMilestone: false },
  mustChangePassword: false,
  passwordChangedAt: null,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function serve(items: NoticeItem[], unreadCount = items.filter((i) => !i.read).length) {
  server.use(
    http.get(`*${API}/notices`, () =>
      HttpResponse.json({ items, page: 1, pageSize: 20, total: items.length, totalPages: 1, unreadCount }),
    ),
    http.get(`*${API}/profile`, () => HttpResponse.json(profile)),
  );
}

describe('Avisos', () => {
  it('lista os avisos, abre o pedido e marca como lido', async () => {
    let read: unknown = null;
    serve([
      notice(1, { kind: 'FORM_FILLED', body: 'Você fechou um Vanguard', metadata: { orderId: '33333333-3333-4333-8333-333333333333' } }),
      notice(2, { kind: 'ANNOUNCEMENT', body: 'Pitch em 10 minutos', title: 'Anderson', read: true }),
    ]);
    server.use(
      http.post(`*${API}/notices/read`, async ({ request }) => {
        read = await request.json();
        return HttpResponse.json({ unreadCount: 0 });
      }),
    );
    const { router } = renderApp({ route: '/avisos', session: 'SELLER' });
    const list = await screen.findByRole('list', { name: 'Lista de avisos' });
    expect(within(list).getByText('Pitch em 10 minutos')).toBeInTheDocument();
    await user.click(within(list).getByText('Você fechou um Vanguard'));
    await waitFor(() => expect(read).toEqual({ ids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'] }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/pedidos/33333333-3333-4333-8333-333333333333'));
  });

  it('marca tudo como lido e salva as preferências', async () => {
    let readBody: unknown = null;
    let prefBody: unknown = null;
    serve([notice(1), notice(2)]);
    server.use(
      http.post(`*${API}/notices/read`, async ({ request }) => {
        readBody = await request.json();
        return HttpResponse.json({ unreadCount: 0 });
      }),
      http.patch(`*${API}/profile/preferences`, async ({ request }) => {
        prefBody = await request.json();
        return HttpResponse.json({ ...profile, preferences: { notifyEachSale: true, notifyMilestone: true } });
      }),
    );
    renderApp({ route: '/avisos', session: 'SELLER' });
    await user.click(await screen.findByRole('button', { name: /Marcar tudo como lido \(2\)/ }));
    await waitFor(() => expect(readBody).toEqual({ all: true }));
    const box = await screen.findByRole('checkbox', { name: 'Avisar quando bater um marco' });
    expect(box).not.toBeChecked();
    await user.click(box);
    await waitFor(() => expect(prefBody).toEqual({ notifyMilestone: true }));
  });

  it('mostra estado vazio e erro com nova tentativa', async () => {
    serve([]);
    renderApp({ route: '/avisos', session: 'SELLER' });
    expect(await screen.findByText('Nenhum aviso por enquanto')).toBeInTheDocument();
  });

  it('mostra erro quando a API falha', async () => {
    server.use(
      http.get(`*${API}/notices`, () => HttpResponse.json(errorBody(500, 'INTERNAL_ERROR', 'Falha.'), { status: 500 })),
      http.get(`*${API}/profile`, () => HttpResponse.json(profile)),
    );
    renderApp({ route: '/avisos', session: 'SELLER' });
    expect(await screen.findByRole('button', { name: /tentar novamente/i })).toBeInTheDocument();
  });

  it('formata a hora do aviso como 14h31', () => {
    expect(noticeTime('2026-11-20T17:31:00.000Z', new Date('2026-11-20T20:00:00.000Z'))).toBe('14h31');
  });
});
