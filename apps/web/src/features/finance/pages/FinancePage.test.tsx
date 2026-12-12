import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { paymentListItem } from '@/features/cashier/test-fixtures';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

const list = (items: ReturnType<typeof paymentListItem>[]) => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
  totalPages: 1,
  totals: { amountCents: 100_000, registeredCount: 1, checkedCount: 0, divergentCount: 0, balanceReceivableCents: 2_020_000, balanceReceivableOrders: 1 },
});

describe('FinancePage', () => {
  it('lista pagamentos, confere e exige observação na divergência', async () => {
    const posts: unknown[] = [];
    server.use(
      http.get('*/api/v1/payments', () => HttpResponse.json(list([paymentListItem()]))),
      http.post('*/api/v1/payments/:id/reconcile', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json({ ...paymentListItem(), reconciliation: 'CHECKED' });
      }),
    );
    renderApp({ route: '/painel/financeiro', session: 'ADMIN' });
    const rows = await screen.findAllByText(/4807 · Juliana Prado/);
    expect(screen.getAllByText('Registrado').length).toBeGreaterThan(0);
    await userEvent.click(rows[0]!);
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByAltText('Comprovante do pedido 4807')).toHaveAttribute(
      'src',
      '/api/v1/files/88888888-8888-4888-8888-888888888801',
    );
    await userEvent.click(within(sheet).getByRole('button', { name: 'Divergente' }));
    expect(await within(sheet).findByText('Explique a divergência.')).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Conferido' }));
    await waitFor(() => expect(posts).toEqual([{ status: 'CHECKED' }]));
  });

  it('filtra por situação na API', async () => {
    const queries: string[] = [];
    server.use(
      http.get('*/api/v1/payments', ({ request }) => {
        queries.push(new URL(request.url).search);
        return HttpResponse.json(list([]));
      }),
    );
    renderApp({ route: '/painel/financeiro', session: 'ADMIN' });
    expect(await screen.findByText('Nenhum pagamento neste filtro.')).toBeInTheDocument();
    expect(queries[0]).toContain('period=ALL');
    expect(screen.getByRole('button', { name: /Exportar notas fiscais/ })).toBeInTheDocument();
  });
});
