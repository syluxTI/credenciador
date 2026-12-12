import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';
import { createMemoryStore, setPaymentQueueStore } from '../offline/queue-store';
import { orderListItem } from '../test-fixtures';

afterEach(() => setPaymentQueueStore(null));

const list = (items: ReturnType<typeof orderListItem>[]) => ({
  items,
  page: 1,
  pageSize: 30,
  total: items.length,
  totalPages: 1,
  queueCount: items.length,
  productTotals: [],
  totalCents: 0,
  queueCents: items.reduce((sum, item) => sum + item.totalCents, 0),
});

describe('CashierPage', () => {
  it('mostra o pedido selecionado, a fila e leva ao pagamento', async () => {
    setPaymentQueueStore(createMemoryStore());
    const other = orderListItem({
      id: '33333333-3333-4333-8333-333333333302',
      number: 4821,
      customer: { ...orderListItem().customer, name: 'Rafael Monteiro' },
      seller: { id: '22222222-2222-4222-8222-222222222233', displayName: 'Mariana C.' },
      totalCents: 120_000,
    });
    const queries: string[] = [];
    server.use(
      http.get('*/api/v1/orders', ({ request }) => {
        queries.push(new URL(request.url).search);
        return HttpResponse.json(list([orderListItem(), other]));
      }),
    );
    const app = renderApp({ route: '/caixa', session: 'CASHIER' });
    expect(await screen.findByText('Juliana Prado')).toBeInTheDocument();
    expect(screen.getByText('Formulário ok')).toBeInTheDocument();
    expect(screen.getByText('Rafael Monteiro')).toBeInTheDocument();
    expect(screen.getByText(/2 pedidos/)).toBeInTheDocument();
    expect(queries[0]).toContain('scope=CASHIER_QUEUE');

    await userEvent.click(screen.getByRole('button', { name: /Rafael Monteiro/ }));
    expect(screen.getByRole('region', { name: 'Pedido 4821 selecionado' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Registrar pagamento' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/pedidos/33333333-3333-4333-8333-333333333302/pagamento'),
    );
  });

  it('busca por nome, CPF ou número e mostra vazio', async () => {
    setPaymentQueueStore(createMemoryStore());
    const queries: string[] = [];
    server.use(
      http.get('*/api/v1/orders', ({ request }) => {
        const url = new URL(request.url);
        queries.push(url.search);
        return HttpResponse.json(list(url.searchParams.get('q') ? [] : [orderListItem()]));
      }),
    );
    renderApp({ route: '/caixa', session: 'CASHIER' });
    await screen.findByText('Juliana Prado');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar pedido' }), '4999');
    expect(await screen.findByText('Nenhum pedido encontrado')).toBeInTheDocument();
    expect(queries.at(-1)).toContain('q=4999');
  });

  it('avisa quando há comprovante guardado no aparelho', async () => {
    setPaymentQueueStore(
      createMemoryStore([
        {
          clientRequestId: '12345678-1234-4234-8234-123456789012',
          userId: '22222222-2222-4222-8222-222222222225',
          orderId: 'o',
          orderNumber: 4807,
          customerName: 'Juliana Prado',
          payment: { method: 'PIX', amountCents: 5000, installments: 1 },
          file: new Blob(['x']),
          fileName: 'a.jpg',
          createdAt: new Date().toISOString(),
          attempts: 0,
          state: 'FAILED',
          errorCode: 'RECEIPT_INVALID',
          errorMessage: 'Comprovante inválido',
        },
      ]),
    );
    server.use(http.get('*/api/v1/orders', () => HttpResponse.json(list([]))));
    renderApp({ route: '/caixa', session: 'CASHIER' });
    expect(await screen.findByText('Pedido 4807 não foi registrado')).toBeInTheDocument();
    expect(screen.getByText('Comprovante inválido')).toBeInTheDocument();
    expect(screen.getByText('Fila vazia')).toBeInTheDocument();
  });
});
