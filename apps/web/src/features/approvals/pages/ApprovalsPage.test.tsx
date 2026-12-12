import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { cancellationApproval, discountApproval, paymentApprovalItem } from '@/features/cashier/test-fixtures';
import { renderApp } from '@/test/render';
import { errorBody, server } from '@/test/server';

const response = (items: unknown[]) => ({ items, teamLabel: 'Time Lia · 2 pedidos', pendingCount: items.length });

describe('ApprovalsPage', () => {
  it('lista desconto e cancelamento do time e aprova com confirmação', async () => {
    const decisions: unknown[] = [];
    server.use(
      http.get('*/api/v1/approvals', () => HttpResponse.json(response([discountApproval(), cancellationApproval()]))),
      http.post('*/api/v1/approvals/discounts/:id/decision', async ({ request }) => {
        decisions.push(await request.json());
        return HttpResponse.json(discountApproval({ status: 'APPROVED' }).request);
      }),
    );
    renderApp({ route: '/aprovacoes', session: 'LEADER' });
    expect(await screen.findByText('Time Lia · 2 pedidos')).toBeInTheDocument();
    expect(screen.getByText('5% no Vanguard à vista para Juliana Prado')).toBeInTheDocument();
    expect(screen.getByText('De R$ 1.000 para R$ 950')).toBeInTheDocument();
    expect(screen.getByText('Cliente desistiu antes do pagamento.')).toBeInTheDocument();
    expect(screen.getByText('Trocar a tag de uma venda é só com o admin.')).toBeInTheDocument();

    const card = screen.getByRole('article', { name: 'Desconto do pedido 4807' });
    await userEvent.click(within(card).getByRole('button', { name: 'Aprovar' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(decisions).toEqual([{ approve: true }]));
  });

  it('recusar exige motivo e envia a observação', async () => {
    const decisions: unknown[] = [];
    server.use(
      http.get('*/api/v1/approvals', () => HttpResponse.json(response([cancellationApproval()]))),
      http.post('*/api/v1/approvals/cancellations/:id/decision', async ({ request }) => {
        decisions.push(await request.json());
        return HttpResponse.json({ ...cancellationApproval().request, status: 'REJECTED' });
      }),
    );
    renderApp({ route: '/aprovacoes', session: 'LEADER' });
    const card = await screen.findByRole('article', { name: 'Cancelamento do pedido 4790' });
    await userEvent.click(within(card).getByRole('button', { name: 'Recusar' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    expect(await within(dialog).findByText(/Explique o motivo/)).toBeInTheDocument();
    expect(decisions).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText(/Motivo da recusa/), 'Cliente já pagou');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    await waitFor(() => expect(decisions).toEqual([{ approve: false, note: 'Cliente já pagou' }]));
  });

  it('mostra o erro do servidor sem fechar a confirmação', async () => {
    server.use(
      http.get('*/api/v1/approvals', () => HttpResponse.json(response([discountApproval()]))),
      http.post('*/api/v1/approvals/discounts/:id/decision', () =>
        HttpResponse.json(errorBody(403, 'APPROVAL_OUT_OF_SCOPE', 'Este pedido não é do seu time.'), { status: 403 }),
      ),
    );
    renderApp({ route: '/aprovacoes', session: 'LEADER' });
    await userEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    expect(await within(dialog).findByText('Este pedido não é do seu time.')).toBeInTheDocument();
  });

  it('mostra vazio quando não há pendências', async () => {
    server.use(http.get('*/api/v1/approvals', () => HttpResponse.json({ items: [], teamLabel: null, pendingCount: 0 })));
    renderApp({ route: '/aprovacoes', session: 'ADMIN' });
    expect(await screen.findByText('Nada para aprovar')).toBeInTheDocument();
  });

  it('cartão de pagamento mostra o comprovante e aprova', async () => {
    const decisions: unknown[] = [];
    server.use(
      http.get('*/api/v1/approvals', () => HttpResponse.json(response([paymentApprovalItem()]))),
      http.post('*/api/v1/approvals/payments/:id/decision', async ({ request }) => {
        decisions.push(await request.json());
        return HttpResponse.json({ ...paymentApprovalItem().request, status: 'APPROVED' });
      }),
    );
    renderApp({ route: '/aprovacoes', session: 'LEADER' });
    const card = await screen.findByRole('article', { name: 'Pagamento do pedido 4807' });
    expect(within(card).getByText('ID E2E-TESTE-1')).toBeInTheDocument();
    expect(within(card).getByRole('img', { name: /Comprovante/ })).toHaveAttribute('src', '/api/v1/files/88888888-8888-4888-8888-888888888801');
    await userEvent.click(within(card).getByRole('button', { name: 'Aprovar' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(decisions).toEqual([{ approve: true }]));
  });

  it('cartão de pagamento de entrada mostra o saldo, as parcelas e a observação', async () => {
    server.use(
      http.get('*/api/v1/approvals', () =>
        HttpResponse.json(
          response([
            paymentApprovalItem({
              amountCents: 180_000,
              downPayment: { totalCents: 2_200_000, balanceCents: 2_020_000, balanceInstallments: 10, balanceNote: 'Boleto mensal a partir de 10/12' },
            }),
          ]),
        ),
      ),
    );
    renderApp({ route: '/aprovacoes', session: 'LEADER' });
    const card = await screen.findByRole('article', { name: 'Pagamento do pedido 4807' });
    expect(within(card).getByText('Entrada R$ 1.800 de R$ 22.000 · saldo R$ 20.200 em 10 parcelas')).toBeInTheDocument();
    expect(within(card).getByText('Boleto mensal a partir de 10/12')).toBeInTheDocument();
  });

  it('recusar pagamento exige motivo', async () => {
    const decisions: unknown[] = [];
    server.use(
      http.get('*/api/v1/approvals', () => HttpResponse.json(response([paymentApprovalItem()]))),
      http.post('*/api/v1/approvals/payments/:id/decision', async ({ request }) => {
        decisions.push(await request.json());
        return HttpResponse.json({ ...paymentApprovalItem().request, status: 'REJECTED' });
      }),
    );
    renderApp({ route: '/aprovacoes', session: 'ADMIN' });
    const card = await screen.findByRole('article', { name: 'Pagamento do pedido 4807' });
    await userEvent.click(within(card).getByRole('button', { name: 'Recusar' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    expect(await within(dialog).findByText(/Explique o motivo/)).toBeInTheDocument();
    expect(decisions).toHaveLength(0);
    await userEvent.type(within(dialog).getByLabelText(/Motivo da recusa/), 'Valor não bate');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    await waitFor(() => expect(decisions).toEqual([{ approve: false, note: 'Valor não bate' }]));
  });
});
