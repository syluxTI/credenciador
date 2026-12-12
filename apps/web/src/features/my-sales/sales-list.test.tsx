import type { MySales, OrderListItem } from '@credenciador/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, server } from '@/test/server';
import { orderDetail, orderListItem } from '../cashier/test-fixtures';

const summary: MySales = {
  period: 'ALL',
  soldCents: 0,
  paidCents: 0,
  soldItems: 0,
  paidItems: 0,
  rankingPosition: null,
  series: [],
  products: [],
  orders: [],
  generatedAt: new Date().toISOString(),
};

const other = orderListItem({
  id: '33333333-3333-4333-8333-333333333302',
  number: 4821,
  status: 'PAID',
  customer: { ...orderListItem().customer, name: 'Rafael Monteiro' },
  seller: { id: '22222222-2222-4222-8222-222222222233', displayName: 'Mariana C.' },
  totalCents: 120_000,
});

function page(items: OrderListItem[], pageNumber = 1, totalPages = 1) {
  return {
    items,
    page: pageNumber,
    pageSize: 20,
    total: items.length,
    totalPages,
    queueCount: 0,
    queueCents: 0,
    productTotals: items.length
      ? [{ product: items[0]!.products[0]!, count: items.length, totalCents: items.reduce((sum, item) => sum + item.totalCents, 0), paidCents: 0 }]
      : [],
    totalCents: items.reduce((sum, item) => sum + item.totalCents, 0),
  };
}

const SELLER_ID = '22222222-2222-4222-8222-222222222233';
const staff = {
  id: SELLER_ID,
  roles: ['SELLER'],
  status: 'ACTIVE',
  name: 'Mariana Costa',
  displayName: 'Mariana C.',
  cpf: null,
  whatsapp: null,
  email: null,
  photoUrl: null,
  teamName: null,
  leader: null,
  pendingInviteExpiresAt: null,
  lastLoginAt: null,
  lastAccessMessage: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
};

function mock(handler: (search: URLSearchParams) => ReturnType<typeof page>) {
  const searches: URLSearchParams[] = [];
  server.use(
    http.get(`*${API}/sales/mine`, () => HttpResponse.json(summary)),
    http.get(`*${API}/users`, () =>
      HttpResponse.json({ items: [staff], page: 1, pageSize: 100, total: 1, totalPages: 1, counts: { active: 1, invited: 0, blocked: 0, deactivated: 0 } }),
    ),
    http.get(`*${API}/orders`, ({ request }) => {
      const search = new URL(request.url).searchParams;
      searches.push(search);
      return HttpResponse.json(handler(search));
    }),
  );
  return searches;
}

describe('Listagem de vendas em /vendas', () => {
  it('lista com escopo ALL, mostra situação, itens e total, e liga ao detalhe e ao pagamento', async () => {
    const searches = mock(() => page([orderListItem(), other]));
    renderApp({ route: '/vendas', session: 'SELLER' });
    expect(await screen.findByText('Juliana Prado')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Minhas vendas' })).toBeInTheDocument();
    expect(searches[0]?.get('scope')).toBe('ALL');
    expect(searches[0]?.get('period')).toBe('ALL');
    expect(screen.getByRole('link', { name: /Juliana Prado/ })).toHaveAttribute('href', `/pedidos/${orderListItem().id}`);
    expect(screen.getByRole('link', { name: 'Registrar pagamento' })).toHaveAttribute(
      'href',
      `/pedidos/${orderListItem().id}/pagamento`,
    );
    expect(screen.getByText('Aguardando pagamento', { selector: 'span *, span' })).toBeInTheDocument();
    expect(screen.queryByText(/tag Mariana/)).not.toBeInTheDocument();
  });

  it('líder e admin veem o vendedor e o título do escopo', async () => {
    mock(() => page([other]));
    const view = renderApp({ route: '/vendas', session: 'LEADER' });
    expect(await screen.findByRole('heading', { name: 'Vendas do seu time' })).toBeInTheDocument();
    expect(await screen.findByText(/tag Mariana C\./)).toBeInTheDocument();
    view.unmount();
    renderApp({ route: '/vendas', session: 'ADMIN' });
    expect(await screen.findByRole('heading', { name: 'Todas as vendas' })).toBeInTheDocument();
  });

  it('filtra por situação, busca com debounce e segue o período', async () => {
    const searches = mock(() => page([orderListItem()]));
    const user = userEvent.setup();
    renderApp({ route: '/vendas', session: 'SELLER' });
    await screen.findByText('Juliana Prado');
    await user.click(screen.getByRole('button', { name: 'Pagas' }));
    await waitFor(() => expect(searches.some((s) => s.get('status') === 'PAID')).toBe(true));
    await user.type(screen.getByRole('searchbox', { name: 'Buscar venda' }), '4821');
    await waitFor(() => expect(searches.some((s) => s.get('q') === '4821' && s.get('status') === 'PAID')).toBe(true));
    // debounce: nenhuma busca parcial
    expect(searches.some((s) => s.get('q') === '4' || s.get('q') === '48')).toBe(false);
    await user.click(screen.getByRole('radio', { name: 'Pós' }));
    await waitFor(() => expect(searches.some((s) => s.get('period') === 'POST')).toBe(true));
  });

  it('admin filtra por vendedor e vê a quantidade vendida por produto', async () => {
    const searches = mock(() => page([orderListItem(), other]));
    const user = userEvent.setup();
    renderApp({ route: '/vendas', session: 'ADMIN' });
    await screen.findByText('Juliana Prado');
    const totals = await screen.findByRole('list', { name: 'Quantidade vendida por produto' });
    expect(totals).toHaveTextContent('2 vendidos');
    expect(totals).toHaveTextContent('R$ 2.200');
    expect(screen.getByText(/2 vendas · R\$ 2\.200/)).toBeInTheDocument();
    await user.click(await screen.findByRole('combobox', { name: 'Vendedor' }));
    await user.click(await screen.findByRole('option', { name: 'Mariana C.' }));
    await waitFor(() => expect(searches.some((s) => s.get('sellerId') === SELLER_ID)).toBe(true));
  });

  it('carrega mais páginas e mostra vazio com filtro', async () => {
    mock((s) => (s.get('page') === '2' ? page([other], 2, 2) : page([orderListItem()], 1, 2)));
    const user = userEvent.setup();
    renderApp({ route: '/vendas', session: 'SELLER' });
    await screen.findByText('Juliana Prado');
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Rafael Monteiro')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('vazio com filtro', async () => {
    mock((s) => (s.get('status') === 'CANCELED' ? page([]) : page([orderListItem()])));
    const user = userEvent.setup();
    renderApp({ route: '/vendas', session: 'SELLER' });
    await screen.findByText('Juliana Prado');
    await user.click(screen.getByRole('button', { name: 'Canceladas' }));
    expect(await screen.findByText('Nenhuma venda encontrada')).toBeInTheDocument();
  });

  it('erro da API mostra o estado de erro', async () => {
    server.use(
      http.get(`*${API}/sales/mine`, () => HttpResponse.json(summary)),
      http.get(`*${API}/orders`, () => HttpResponse.json({ message: 'x' }, { status: 500 })),
    );
    renderApp({ route: '/vendas', session: 'SELLER' });
    expect(await screen.findByText('Não foi possível carregar as vendas')).toBeInTheDocument();
  });

  it('o voltar do detalhe leva de volta a /vendas', async () => {
    mock(() => page([orderListItem()]));
    const user = userEvent.setup();
    const app = renderApp({ route: '/vendas', session: 'SELLER' });
    await user.click(await screen.findByRole('link', { name: /Juliana Prado/ }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe(`/pedidos/${orderListItem().id}`));
    expect(app.router.state.location.state).toEqual({ from: '/vendas' });
  });

  it('o voltar do detalhe usa a origem só se for caminho interno', async () => {
    mock(() => page([orderListItem()]));
    server.use(http.get(`*${API}/orders/${orderListItem().id}`, () => HttpResponse.json(orderDetail())));
    const app = renderApp({ route: '/vendas', session: 'SELLER' });
    await screen.findByText('Juliana Prado');
    await app.router.navigate(`/pedidos/${orderListItem().id}`, { state: { from: '/vendas' } });
    expect(await screen.findByRole('link', { name: 'Voltar' })).toHaveAttribute('href', '/vendas');
    await app.router.navigate(`/pedidos/${orderListItem().id}`, { state: { from: '//exemplo.invalid/x' } });
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute('href', `/clientes/${orderDetail().customer.id}`),
    );
  });
});
