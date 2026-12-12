import type { CustomerSearchResult, DoorCustomerListResponse } from '@credenciador/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import DoorCustomersPage from './pages/DoorCustomersPage';

const T1 = '33333333-3333-4333-8333-333333333331';
const T2 = '33333333-3333-4333-8333-333333333332';
const T3 = '33333333-3333-4333-8333-333333333333';

const ticket = (id: string, over: Record<string, unknown> = {}) => ({
  id, status: 'PENDING', category: 'VIP', source: 'SPREADSHEET', externalTicketId: null, externalOrderId: null,
  validatedAt: null, validatedByName: null, ...over,
});

const customer = (id: string, name: string, tickets: unknown[]): CustomerSearchResult =>
  ({ id, name, documentMasked: '***.456.789-**', documentType: 'CPF', company: 'Souza Engenharia', tickets }) as CustomerSearchResult;

const page = (p: number, totalPages: number, items: CustomerSearchResult[]): DoorCustomerListResponse => ({
  items, page: p, pageSize: 30, total: 31, totalPages,
});

describe('DoorCustomersPage', () => {
  it('lista, filtra, busca, pagina e abre o ingresso', async () => {
    const queries: Record<string, string>[] = [];
    server.use(
      http.get('*/api/v1/customers/door-list', ({ request }) => {
        const params = Object.fromEntries(new URL(request.url).searchParams);
        queries.push(params);
        if (params.page === '2') return HttpResponse.json(page(2, 2, [customer('44444444-4444-4444-8444-444444444443', 'Zélia Prado', [ticket(T3)])]));
        return HttpResponse.json(
          page(1, 2, [
            customer('44444444-4444-4444-8444-444444444441', 'Maria Souza', [
              ticket(T1, { status: 'VALIDATED', validatedAt: '2026-11-20T17:05:00.000Z' }),
              ticket(T2, { category: 'Gold' }),
            ]),
          ]),
        );
      }),
    );
    renderWithProviders(<DoorCustomersPage />, { session: 'CREDENTIALER' });
    expect(await screen.findByRole('heading', { name: 'Clientes' })).toBeInTheDocument();
    const item = await screen.findByTestId('customer-item');
    expect(item).toHaveTextContent('Maria Souza');
    expect(item).toHaveTextContent('Souza Engenharia');
    expect(item).toHaveTextContent('***.456.789-**');
    expect(item).toHaveTextContent(/Presente \d{2}h\d{2}/);
    expect(item).toHaveTextContent('Aguardando');
    expect(within(item).getByRole('link', { name: /Gold/ })).toHaveAttribute('href', `/credenciamento/ingresso/${T2}`);
    expect(queries[0]).toMatchObject({ page: '1', presence: 'ALL' });

    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Zélia Prado')).toBeInTheDocument();
    expect(queries.at(-1)).toMatchObject({ page: '2' });
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Presentes hoje' }));
    await screen.findByTestId('customer-item');
    expect(queries.some((query) => query.presence === 'PRESENT_TODAY')).toBe(true);

    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar cliente' }), 'maria');
    await screen.findByTestId('customer-item');
    await vi_waitFor(() => queries.some((query) => query.q === 'maria'));
  });

  it('vazio e erro', async () => {
    server.use(http.get('*/api/v1/customers/door-list', () => HttpResponse.json(page(1, 1, []))));
    const view = renderWithProviders(<DoorCustomersPage />, { session: 'CREDENTIALER' });
    expect(await screen.findByText('Nenhum cliente encontrado')).toBeInTheDocument();
    view.unmount();
    server.use(http.get('*/api/v1/customers/door-list', () => HttpResponse.json({}, { status: 500 })));
    renderWithProviders(<DoorCustomersPage />, { session: 'CREDENTIALER' });
    expect(await screen.findByText('Não foi possível carregar os clientes')).toBeInTheDocument();
  });
});

async function vi_waitFor(check: () => boolean): Promise<void> {
  const { waitFor } = await import('@testing-library/react');
  await waitFor(() => expect(check()).toBe(true));
}
