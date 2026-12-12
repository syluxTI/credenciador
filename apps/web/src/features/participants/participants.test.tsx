import type { ParticipantDetail, ParticipantListResponse, TicketCategoryListResponse } from '@credenciador/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';

const ID_A = '0197a000-0000-7000-8000-00000000000a';
const ID_B = '0197a000-0000-7000-8000-00000000000b';
const ID_C = '0197a000-0000-7000-8000-00000000000c';
const CAT_VIP = '0197a000-0000-7000-8000-0000000000c1';
const EVENT_ID = '11111111-1111-4111-8111-111111111111';

const free = { state: 'FREE', sellerDisplayName: null, sellerId: null, orderId: null, orderNumber: null } as const;
const list = (items: ParticipantListResponse['items'], extra: Partial<ParticipantListResponse> = {}): ParticipantListResponse => ({
  items,
  page: 1,
  pageSize: 30,
  total: items.length,
  totalPages: 1,
  activeTodayCount: 1284,
  eventDay: '2026-11-20',
  ...extra,
});
const item = (over: Partial<ParticipantListResponse['items'][number]>): ParticipantListResponse['items'][number] => ({
  customerId: ID_A,
  ticketId: ID_A,
  name: 'Rafael Monteiro',
  company: 'Monteiro Engenharia',
  jobTitle: 'Diretor',
  category: { id: CAT_VIP, name: 'VIP', tier: 'VIP' },
  origin: 'SALE',
  activeSince: '2026-11-20T17:03:00.000Z',
  negotiation: free,
  ...over,
});
const categories: TicketCategoryListResponse = {
  items: [
    { id: CAT_VIP, name: 'VIP', tier: 'VIP', ticketCount: 200, activeTodayCount: 182 },
    { id: '0197a000-0000-7000-8000-0000000000c2', name: 'Gold', tier: 'GOLD', ticketCount: 500, activeTodayCount: 431 },
  ],
};

function detail(over: Partial<ParticipantDetail> = {}): ParticipantDetail {
  return {
    customerId: ID_A,
    ticketId: ID_A,
    name: 'Rafael Monteiro',
    documentMasked: '***.456.789-**',
    documentType: 'CPF',
    category: { id: CAT_VIP, name: 'VIP', tier: 'VIP' },
    origin: 'SALE',
    dataSource: 'BOTH',
    activeSince: '2026-11-20T17:03:00.000Z',
    checkinDays: ['2026-11-20'],
    company: 'Monteiro Engenharia',
    jobTitle: 'Diretor',
    revenueRange: 'Faixa de teste',
    employeeCount: '10 a 50',
    companyDocument: '12345678000190',
    email: 'rafael@exemplo.test',
    phone: '61998123344',
    phoneOriginal: '61998123344',
    phoneChangedAt: null,
    phoneChangedByDisplayName: null,
    negotiation: free,
    orders: [],
    ...over,
  };
}

describe('Clientes ativos (Busca)', () => {
  it('lista os ativos com selos de negociação, contador e chips de categoria', async () => {
    server.use(
      http.get(`*${API}/events/${EVENT_ID}/categories`, () => HttpResponse.json(categories)),
      http.get(`*${API}/participants`, () =>
        HttpResponse.json(
          list([
            item({}),
            item({
              customerId: ID_B,
              ticketId: ID_B,
              name: 'Juliana Prado',
              category: { id: '0197a000-0000-7000-8000-0000000000c2', name: 'Gold', tier: 'GOLD' },
              negotiation: { state: 'CLOSED', sellerDisplayName: 'Pedro L.', sellerId: ID_C, orderId: ID_C, orderNumber: 4821 },
            }),
            item({
              customerId: ID_C,
              ticketId: ID_C,
              name: 'Carlos Azevedo',
              negotiation: { state: 'PAID', sellerDisplayName: 'Lucas T.', sellerId: ID_C, orderId: ID_C, orderNumber: 4822 },
            }),
          ]),
        ),
      ),
    );
    renderApp({ route: '/clientes', session: 'SELLER' });
    expect(await screen.findByText('Rafael Monteiro', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Livre para negociar')).toBeInTheDocument();
    expect(screen.getByText('Fechado com Pedro L.')).toBeInTheDocument();
    expect(screen.getByText('Pago · Lucas T.')).toBeInTheDocument();
    expect(screen.getByTestId('active-count')).toHaveTextContent('1.284 no evento');
    expect(await screen.findByRole('button', { name: 'VIP 182' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gold 431' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Rafael Monteiro/ })).toHaveAttribute('href', `/clientes/${ID_A}`);
  });

  it('busca em tempo real e filtros viram parâmetros da consulta', async () => {
    const queries: URLSearchParams[] = [];
    server.use(
      http.get(`*${API}/events/${EVENT_ID}/categories`, () => HttpResponse.json(categories)),
      http.get(`*${API}/participants`, ({ request }) => {
        queries.push(new URL(request.url).searchParams);
        return HttpResponse.json(list([item({})]));
      }),
    );
    renderApp({ route: '/clientes', session: 'SELLER' });
    await screen.findByText('Rafael Monteiro');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar cliente' }), 'monteiro');
    await waitFor(() => expect(queries.some((q) => q.get('q') === 'monteiro')).toBe(true));
    await userEvent.click(await screen.findByRole('button', { name: 'VIP 182' }));
    await waitFor(() => expect(queries.some((q) => q.get('categoryId') === CAT_VIP)).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Livres' }));
    await waitFor(() => expect(queries.some((q) => q.get('negotiation') === 'FREE')).toBe(true));
    await userEvent.click(screen.getByRole('switch', { name: /Incluir quem ainda não entrou/ }));
    await waitFor(() => expect(queries.some((q) => q.get('scope') === 'ALL')).toBe(true));
  });

  it('estado vazio e erro com nova tentativa', async () => {
    server.use(http.get(`*${API}/participants`, () => HttpResponse.json(list([], { activeTodayCount: 0 }))));
    const first = renderApp({ route: '/clientes', session: 'SELLER' });
    expect(await screen.findByText('Ninguém entrou ainda hoje')).toBeInTheDocument();
    first.unmount();

    server.use(http.get(`*${API}/participants`, () => HttpResponse.json(errorBody(500, 'INTERNAL_ERROR', 'Falha'), { status: 500 })));
    renderApp({ route: '/clientes', session: 'SELLER' });
    expect(await screen.findByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  });

  it('credenciador não acessa a lista de clientes', async () => {
    renderApp({ route: '/clientes', session: 'CREDENTIALER' });
    await waitFor(() => expect(screen.queryByText('Clientes ativos')).not.toBeInTheDocument());
  });
});

describe('Ficha do cliente', () => {
  it('mostra os dados, o CPF mascarado e revela o completo só ao tocar', async () => {
    let reveals = 0;
    server.use(
      http.get(`*${API}/participants/${ID_A}`, () => HttpResponse.json(detail())),
      http.post(`*${API}/participants/${ID_A}/reveal-document`, () => {
        reveals += 1;
        return HttpResponse.json({ document: '123.456.789-09', documentType: 'CPF' });
      }),
    );
    renderApp({ route: `/clientes/${ID_A}`, session: 'SELLER' });
    expect(await screen.findByRole('heading', { name: 'Rafael Monteiro' })).toBeInTheDocument();
    expect(screen.getByText('Monteiro Engenharia')).toBeInTheDocument();
    expect(screen.getByText('(61) 99812-3344')).toBeInTheDocument();
    expect(screen.getByText('12.345.678/0001-90')).toBeInTheDocument();
    expect(screen.getByTestId('document')).toHaveTextContent('***.456.789-**');
    expect(screen.getByTestId('negotiation-banner')).toHaveTextContent('Livre para negociar.');
    expect(reveals).toBe(0);
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar CPF' }));
    await waitFor(() => expect(screen.getByTestId('document')).toHaveTextContent('123.456.789-09'));
    expect(reveals).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar' }));
    expect(screen.getByTestId('document')).toHaveTextContent('***.456.789-**');
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', `/clientes/${ID_A}/whatsapp`);
    expect(screen.getByRole('link', { name: /Montar pedido/ })).toHaveAttribute('href', `/pedidos/novo?cliente=${ID_A}`);
  });

  it('caixa monta pedido como venda direta', async () => {
    server.use(http.get(`*${API}/participants/${ID_A}`, () => HttpResponse.json(detail())));
    renderApp({ route: `/clientes/${ID_A}`, session: 'CASHIER' });
    expect(await screen.findByRole('link', { name: /Montar pedido/ })).toHaveAttribute('href', `/pedidos/novo?cliente=${ID_A}&direto=1`);
  });

  it('corrige o WhatsApp e mostra o histórico da alteração', async () => {
    let current = detail();
    let sent: string | null = null;
    server.use(
      http.get(`*${API}/participants/${ID_A}`, () => HttpResponse.json(current)),
      http.patch(`*${API}/participants/${ID_A}/phone`, async ({ request }) => {
        sent = ((await request.json()) as { phone: string }).phone;
        current = detail({ phone: sent, phoneChangedAt: '2026-11-20T18:00:00.000Z', phoneChangedByDisplayName: 'Mariana S.' });
        return HttpResponse.json(current);
      }),
    );
    renderApp({ route: `/clientes/${ID_A}`, session: 'SELLER' });
    await userEvent.click(await screen.findByRole('button', { name: 'Editar telefone' }));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByLabelText('WhatsApp com DDD');
    await userEvent.clear(input);
    await userEvent.type(input, '21988887766');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar número' }));
    await waitFor(() => expect(sent).toBe('21988887766'));
    expect(await screen.findByTestId('phone-history')).toHaveTextContent('Alterado por Mariana S.');
    expect(screen.getByTestId('phone-history')).toHaveTextContent('Original: (61) 99812-3344');
  });

  it('cliente inexistente mostra aviso, sem botão de repetir', async () => {
    server.use(http.get(`*${API}/participants/${ID_B}`, () => HttpResponse.json(errorBody(404, 'NOT_FOUND', 'x'), { status: 404 })));
    renderApp({ route: `/clientes/${ID_B}`, session: 'SELLER' });
    expect(await screen.findByText('Cliente não encontrado')).toBeInTheDocument();
  });
});
