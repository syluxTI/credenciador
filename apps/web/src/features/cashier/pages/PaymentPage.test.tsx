import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notify } from '@/design-system';
import { renderApp } from '@/test/render';
import { errorBody, server } from '@/test/server';
import { createMemoryStore, setPaymentQueueStore, type PaymentQueueStore } from '../offline/queue-store';
import { ORDER_ID, orderDetail, orderListItem, paymentListItem } from '../test-fixtures';

vi.mock('@/lib/image', () => ({
  compressImage: (file: File) => Promise.resolve(file),
  ImageCompressionError: class ImageCompressionError extends Error {},
}));

const FILE_ID = '88888888-8888-4888-8888-888888888801';
const fileMeta = {
  id: FILE_ID,
  purpose: 'PAYMENT_RECEIPT',
  mimeType: 'image/jpeg',
  sizeBytes: 3,
  sha256: 'abc',
  url: `/api/v1/files/${FILE_ID}`,
  createdAt: '2026-12-05T14:00:00.000Z',
};
const { order: _order, ...paymentBody } = paymentListItem();
const paid = {
  payment: paymentBody,
  order: { id: ORDER_ID, number: 4807, status: 'PAYMENT_REVIEW', totalCents: 100_000, paidCents: 100_000, sentToReview: true, downPayment: false },
  replayed: false,
};

let store: PaymentQueueStore;
let bodies: Record<string, unknown>[];

function baseHandlers() {
  server.use(
    http.get(`*/api/v1/orders/${ORDER_ID}`, () => HttpResponse.json(orderDetail())),
    http.get('*/api/v1/orders', () =>
      HttpResponse.json({ items: [orderListItem()], page: 1, pageSize: 30, total: 1, totalPages: 1, queueCount: 1, queueCents: 100_000, productTotals: [], totalCents: 100_000 }),
    ),
    http.post('*/api/v1/files', () => HttpResponse.json(fileMeta, { status: 201 })),
  );
}

async function attachReceipt() {
  const input = await screen.findByTestId('receipt-gallery');
  await userEvent.upload(input, new File(['abc'], 'pix.jpg', { type: 'image/jpeg' }));
  await screen.findByTestId('receipt-selected');
}

beforeEach(() => {
  store = createMemoryStore();
  setPaymentQueueStore(store);
  bodies = [];
  baseHandlers();
});
afterEach(() => {
  setPaymentQueueStore(null);
  vi.restoreAllMocks();
});

describe('PaymentPage', () => {
  it('registra o pagamento com comprovante e identificador de requisição e volta ao caixa', async () => {
    server.use(
      http.post(`*/api/v1/orders/${ORDER_ID}/payments`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(paid, { status: 201 });
      }),
    );
    const app = renderApp({ route: `/pedidos/${ORDER_ID}/pagamento`, session: 'CASHIER' });
    expect(await screen.findByRole('heading', { name: 'R$ 1.000' })).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Confirmar pagamento' });
    expect(confirm).toBeDisabled();
    await attachReceipt();
    await userEvent.type(screen.getByLabelText('ID da transação'), 'E2E123');
    await userEvent.click(confirm);
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/caixa'));
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      method: 'PIX',
      amountCents: 100_000,
      installments: 1,
      transactionId: 'E2E123',
      receiptFileId: FILE_ID,
    });
    expect(String(bodies[0]?.clientRequestId)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('registra como entrada: envia downPayment e avisa que foi para aprovação', async () => {
    server.use(
      http.post(`*/api/v1/orders/${ORDER_ID}/payments`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ ...paid, order: { ...paid.order, downPayment: true } }, { status: 201 });
      }),
    );
    const success = vi.spyOn(notify, 'success');
    const app = renderApp({ route: `/pedidos/${ORDER_ID}/pagamento`, session: 'CASHIER' });
    await screen.findByRole('heading', { name: 'R$ 1.000' });
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    const amount = screen.getByLabelText('Valor');
    await userEvent.clear(amount);
    await userEvent.type(amount, '300');
    await userEvent.click(await screen.findByRole('switch', { name: /É a entrada/ }));
    await attachReceipt();
    expect(screen.getByRole('button', { name: 'Confirmar pagamento' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Parcelas do saldo/), '10');
    await userEvent.type(screen.getByLabelText('Como será pago o saldo'), 'boleto mensal');
    expect(screen.getByText('Saldo de R$ 700 em 10 parcelas')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar pagamento' }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/caixa'));
    expect(bodies[0]).toMatchObject({
      amountCents: 30_000,
      downPayment: { balanceInstallments: 10, balanceNote: 'boleto mensal' },
    });
    expect(success).toHaveBeenCalledWith('Entrada registrada. A venda foi para aprovação do líder.', 'Pedido 4807');
  });

  it('a opção de entrada some quando o valor quita o saldo', async () => {
    renderApp({ route: `/pedidos/${ORDER_ID}/pagamento`, session: 'CASHIER' });
    await screen.findByRole('heading', { name: 'R$ 1.000' });
    const amount = screen.getByLabelText('Valor');
    await userEvent.clear(amount);
    await userEvent.type(amount, '300');
    expect(await screen.findByRole('switch', { name: /É a entrada/ })).toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '1000');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('pedido pago com saldo permite registrar a parcela, sem a opção de entrada', async () => {
    server.use(
      http.get(`*/api/v1/orders/${ORDER_ID}`, () =>
        HttpResponse.json(orderDetail({ status: 'PAID', paidCents: 30_000, balanceCents: 70_000 })),
      ),
      http.post(`*/api/v1/orders/${ORDER_ID}/payments`, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ ...paid, order: { ...paid.order, status: 'PAID', sentToReview: false } }, { status: 201 });
      }),
    );
    const app = renderApp({ route: `/pedidos/${ORDER_ID}/pagamento`, session: 'CASHIER' });
    expect(await screen.findByText('Parcela do saldo')).toBeInTheDocument();
    const amount = screen.getByLabelText('Valor');
    await userEvent.clear(amount);
    await userEvent.type(amount, '100');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    await attachReceipt();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar pagamento' }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/caixa'));
    expect(bodies[0]).toMatchObject({ amountCents: 10_000 });
    expect(bodies[0]).not.toHaveProperty('downPayment');
  });

  it('abre sem internet e sem dados em cache: avisa em vez de ficar carregando para sempre', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderApp({ route: `/pedidos/${ORDER_ID}/pagamento`, session: 'CASHIER' });
    expect(await screen.findByText('Sem internet e sem dados deste pedido')).toBeInTheDocument();
  });

  it('sem conexão guarda no aparelho e reenvia depois com o mesmo clientRequestId', async () => {
    let attempt = 0;
    server.use(
      http.post(`*/api/v1/orders/${ORDER_ID}/payments`, async ({ request }) => {
        attempt += 1;
        bodies.push((await request.json()) as Record<string, unknown>);
        return attempt === 1 ? HttpResponse.error() : HttpResponse.json(paid, { status: 201 });
      }),
    );
    const app = renderApp({ route: `/pedidos/${ORDER_ID}/pagamento`, session: 'CASHIER' });
    await screen.findByRole('heading', { name: 'R$ 1.000' });
    await attachReceipt();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar pagamento' }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/caixa'));
    // a tela do caixa reenvia sozinha; a entrada sai da fila quando o servidor aceita
    await waitFor(() => expect(attempt).toBeGreaterThanOrEqual(2), { timeout: 4000 });
    await waitFor(async () => expect(await store.list()).toHaveLength(0), { timeout: 4000 });
    expect(bodies[1]?.clientRequestId).toBe(bodies[0]?.clientRequestId);
  });

  it('alerta de duplicidade: só grava depois de confirmar, com o mesmo identificador', async () => {
    let attempt = 0;
    server.use(
      http.post(`*/api/v1/orders/${ORDER_ID}/payments`, async ({ request }) => {
        attempt += 1;
        bodies.push((await request.json()) as Record<string, unknown>);
        if (attempt === 1) {
          return HttpResponse.json(
            errorBody(409, 'PAYMENT_POSSIBLE_DUPLICATE', 'Possível duplicidade', {
              meta: {
                matches: [
                  {
                    paymentId: '77777777-7777-4777-8777-777777777702',
                    orderNumber: 4790,
                    reason: 'TRANSACTION_ID',
                    amountCents: 100_000,
                    method: 'PIX',
                    registeredByDisplayName: 'Cris C.',
                    createdAt: '2026-12-05T13:00:00.000Z',
                  },
                ],
              },
            }),
            { status: 409 },
          );
        }
        return HttpResponse.json(paid, { status: 201 });
      }),
    );
    const app = renderApp({ route: `/pedidos/${ORDER_ID}/pagamento`, session: 'CASHIER' });
    await screen.findByRole('heading', { name: 'R$ 1.000' });
    await attachReceipt();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar pagamento' }));
    expect(await screen.findByText('Mesmo ID de transação')).toBeInTheDocument();
    expect(screen.getByText(/Pedido 4790/)).toBeInTheDocument();
    expect(app.router.state.location.pathname).toContain('/pagamento');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar mesmo assim' }));
    await waitFor(() => expect(app.router.state.location.pathname).toBe('/caixa'));
    expect(bodies[0]?.confirmDuplicate).toBeUndefined();
    expect(bodies[1]).toMatchObject({ confirmDuplicate: true, clientRequestId: bodies[0]?.clientRequestId });
  });

  it('não deixa passar do saldo', async () => {
    renderApp({ route: `/pedidos/${ORDER_ID}/pagamento`, session: 'CASHIER' });
    await screen.findByRole('heading', { name: 'R$ 1.000' });
    await attachReceipt();
    const amount = screen.getByLabelText('Valor');
    await userEvent.clear(amount);
    await userEvent.type(amount, '1500');
    expect(await screen.findByText(/passa do saldo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar pagamento' })).toBeDisabled();
  });
});
