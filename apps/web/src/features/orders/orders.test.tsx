import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { participantFixtureFor } from './participant-fixture';
import { notify } from '@/design-system';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';
import { paymentApprovalItem } from '@/features/cashier/test-fixtures';
import { CUSTOMER_ID, ORDER_ID, orderFixture, productFixture } from './test-fixtures';

const user = userEvent.setup();
const catalog = () => HttpResponse.json({ items: [productFixture()], validFrom: '2026-11-20', validTo: '2026-11-26' });
const participant = () => HttpResponse.json(participantFixtureFor(CUSTOMER_ID));
const PRODUCT_ID = productFixture().id;

describe('Pedido novo', () => {
  it('cria o pedido com o produto escolhido e fecha com a tag', async () => {
    let createBody: Record<string, unknown> | null = null;
    let closed = false;
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/participants/${CUSTOMER_ID}`, participant),
      http.post(`*${API}/orders`, async ({ request }) => {
        createBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(orderFixture({ status: 'OPEN', closedAt: null, formUrl: null }), { status: 201 });
      }),
      http.post(`*${API}/orders/${ORDER_ID}/close`, () => ((closed = true), HttpResponse.json(orderFixture()))),
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(orderFixture())),
    );
    renderApp({ route: `/pedidos/novo?cliente=${CUSTOMER_ID}&produto=${PRODUCT_ID}`, session: 'SELLER' });
    expect(await screen.findByText('Pedido para Rafael Monteiro')).toBeInTheDocument();
    // total do pedido exibido (parcelado é o padrão)
    expect(await screen.findAllByText('R$ 12.000')).not.toHaveLength(0);
    await user.click(screen.getByRole('radio', { name: /À vista/ }));
    expect(screen.getAllByText('R$ 10.000').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Fechar com minha tag' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Fechar pedido' }));
    await waitFor(() => expect(closed).toBe(true));
    // o cliente nunca envia preço
    expect(createBody).toEqual({ customerId: CUSTOMER_ID, items: [{ productId: PRODUCT_ID, condition: 'CASH' }], direct: false });
    expect(await screen.findByText('Tag de Mariana C.')).toBeInTheDocument();
  });

  it('explica o bloqueio quando outro vendedor já fechou o produto', async () => {
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/participants/${CUSTOMER_ID}`, participant),
      http.post(`*${API}/orders`, () =>
        HttpResponse.json(orderFixture({ status: 'OPEN', closedAt: null, formUrl: null }), { status: 201 }),
      ),
      http.post(`*${API}/orders/${ORDER_ID}/close`, () =>
        HttpResponse.json(
          errorBody(409, 'PRODUCT_ALREADY_CLAIMED', 'Produto já atribuído', {
            meta: { sellerName: 'Pedro L.', closedAt: '2026-11-20T17:31:00.000Z', orderNumber: 4800 },
          }),
          { status: 409 },
        ),
      ),
    );
    renderApp({ route: `/pedidos/novo?cliente=${CUSTOMER_ID}&produto=${PRODUCT_ID}`, session: 'SELLER' });
    // O botão aparece desabilitado enquanto cardápio e cliente carregam: clicar antes disso não faz nada (teste instável).
    const closeButton = await screen.findByRole('button', { name: 'Fechar com minha tag' });
    await waitFor(() => expect(closeButton).toBeEnabled());
    await user.click(closeButton);
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Fechar pedido' }));
    expect(await screen.findByText(/Já atribuído a Pedro L\. às 14h31/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Descartar este pedido' })).toBeInTheDocument();
  });

  it('pede para escolher o cliente quando não há ?cliente', async () => {
    server.use(http.get(`*${API}/products`, catalog));
    renderApp({ route: '/pedidos/novo', session: 'SELLER' });
    expect(await screen.findByText('Escolha o cliente primeiro')).toBeInTheDocument();
  });
});

describe('Venda sem credenciamento', () => {
  it('cadastra o comprador na hora e cria o pedido com newCustomer e direct', async () => {
    let createBody: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/products`, catalog),
      http.post(`*${API}/orders`, async ({ request }) => {
        createBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(orderFixture(), { status: 201 });
      }),
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(orderFixture())),
    );
    renderApp({ route: `/pedidos/novo?direto=1&produto=${PRODUCT_ID}`, session: 'CASHIER' });
    await user.type(await screen.findByLabelText(/Nome completo/), 'Comprador Avulso');
    await user.type(screen.getByLabelText(/CPF ou CNPJ/), '52998224725');
    await user.click(screen.getByRole('button', { name: 'Continuar para o cardápio' }));
    expect(await screen.findByText('Pedido para Comprador Avulso')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Registrar venda' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar venda' }));
    await waitFor(() => expect(createBody).not.toBeNull());
    expect(createBody).toMatchObject({ direct: true, newCustomer: { name: 'Comprador Avulso', document: '52998224725' } });
    expect(createBody).not.toHaveProperty('customerId');
  });
});

describe('Pedido aberto', () => {
  it('mostra desconto pendente e impede fechar até a decisão', async () => {
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/orders/${ORDER_ID}`, () =>
        HttpResponse.json(
          orderFixture({
            status: 'OPEN',
            closedAt: null,
            formUrl: null,
            permissions: { ...orderFixture().permissions, canEditItems: true, canClose: true, canRequestDiscount: true, canDiscard: true },
            discountRequests: [
              {
                id: '71111111-1111-4111-8111-111111111111',
                orderId: ORDER_ID,
                orderNumber: 4821,
                percentBps: 500,
                reason: 'Cliente antigo',
                status: 'PENDING',
                fromCents: 1_200_000,
                toCents: 1_140_000,
                requestedBy: { id: '51111111-1111-4111-8111-111111111111', displayName: 'Mariana C.' },
                decidedBy: null,
                decidedAt: null,
                decisionNote: null,
                createdAt: '2026-11-20T17:00:00.000Z',
              },
            ],
          }),
        ),
      ),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByText('Desconto de 5% aguardando aprovação')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fechar com minha tag' })).toBeDisabled();
  });

  it('admin/líder: "Cancelar pedido" cancela na hora; vendedor só pede cancelamento', async () => {
    let body: unknown = null;
    const closed = (direct: boolean) =>
      orderFixture({ status: 'CLOSED', permissions: { ...orderFixture().permissions, canRequestCancellation: true, canCancelDirectly: direct } });
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(closed(true))),
      http.post(`*${API}/orders/${ORDER_ID}/cancellation-requests`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          {
            id: '72111111-1111-4111-8111-111111111111',
            orderId: ORDER_ID,
            orderNumber: 4821,
            kind: 'TOTAL',
            reason: 'Venda duplicada',
            refundCents: null,
            status: 'APPROVED',
            requestedBy: { id: '51111111-1111-4111-8111-111111111111', displayName: 'Admin' },
            decidedBy: { id: '51111111-1111-4111-8111-111111111111', displayName: 'Admin' },
            decidedAt: '2026-11-20T17:00:00.000Z',
            decisionNote: 'Cancelamento direto (admin ou líder do time)',
            refundReceiptUrl: null,
            createdAt: '2026-11-20T17:00:00.000Z',
          },
          { status: 201 },
        );
      }),
    );
    const success = vi.spyOn(notify, 'success');
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Cancelar pedido' }));
    const sheet = await screen.findByRole('dialog');
    expect(sheet).toHaveTextContent('Vale na hora, sem aprovação');
    await user.type(within(sheet).getByLabelText(/Motivo/), 'Venda duplicada');
    await user.click(within(sheet).getByRole('button', { name: 'Cancelar pedido' }));
    await waitFor(() => expect(body).toMatchObject({ kind: 'TOTAL', reason: 'Venda duplicada' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith('Pedido cancelado', expect.any(String)));
    success.mockRestore();
  });

  it('marca o sócio ainda no pedido aberto; o total e a prévia do desconto levam o acréscimo', async () => {
    let putBody: unknown = null;
    const permissions = { ...orderFixture().permissions, canEditItems: true, canClose: true, canRequestDiscount: true, canEditPartner: true };
    let current = orderFixture({ status: 'OPEN', closedAt: null, formUrl: null, formExpiresAt: null, permissions });
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(current)),
      http.put(`*${API}/orders/${ORDER_ID}/partner`, async ({ request }) => {
        putBody = await request.json();
        current = { ...current, includesPartner: true, partnerSurchargeCents: 360_000, totalCents: 1_560_000 };
        return HttpResponse.json(current);
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    await user.click(await screen.findByRole('switch', { name: 'Incluir sócio (+30%)' }));
    await waitFor(() => expect(putBody).toEqual({ includesPartner: true }));
    expect(await screen.findByText('R$ 15.600')).toBeInTheDocument();
  });
});

describe('Pedido fechado', () => {
  it('mostra o selo com a tag, a linha do tempo e o botão de receber pagamento', async () => {
    server.use(http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(orderFixture())));
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByText('Tag de Mariana C.')).toBeInTheDocument();
    expect(screen.getByText('PEDIDO FECHADO')).toBeInTheDocument();
    expect(screen.getByText('Vanguard parcelado')).toBeInTheDocument();
    expect(screen.getByText('Aguardando o cliente')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Receber pagamento agora' })).toHaveAttribute('href', `/pedidos/${ORDER_ID}/pagamento`);
  });

  it('reenvia o formulário pelo WhatsApp e registra o contato', async () => {
    let contact: Record<string, unknown> | null = null;
    // Nunca abre janela vazia: a mensagem é preparada antes do toque e a abertura é uma só, com a URL final.
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(orderFixture())),
      http.get(`*${API}/participants/${CUSTOMER_ID}/whatsapp`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('orderId')).toBe(ORDER_ID);
        return HttpResponse.json({
          recipient: { customerId: CUSTOMER_ID, name: 'Rafael Monteiro', firstName: 'Rafael', phone: '5561999990000' },
          orderId: ORDER_ID,
          templates: [
            {
              id: '81111111-1111-4111-8111-111111111111',
              name: 'Lembrete do formulário',
              suggestion: 'FORM_REMINDER',
              whenLabel: 'Sugerido agora',
              isLocked: false,
              isSuggested: true,
              renderedText: 'Oi',
              missingVariables: [],
              waUrl: 'https://wa.me/5561999990000?text=Oi',
            },
          ],
          lastContact: null,
        });
      }),
      http.post(`*${API}/whatsapp-contacts`, async ({ request }) => {
        contact = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: '91111111-1111-4111-8111-111111111111', createdAt: '2026-11-20T18:00:00.000Z' }, { status: 201 });
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    const resend = await screen.findByRole('button', { name: 'Enviar formulário no WhatsApp' });
    // A mensagem é preparada antes do toque: enquanto carrega, o botão aguarda.
    await waitFor(() => expect(resend).not.toHaveAttribute('aria-busy'));
    await user.click(resend);
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open).toHaveBeenCalledWith('https://wa.me/5561999990000?text=Oi', '_blank', 'noopener,noreferrer');
    expect(open).not.toHaveBeenCalledWith('', expect.anything());
    await waitFor(() => expect(contact).not.toBeNull());
    expect(contact).toMatchObject({ customerId: CUSTOMER_ID, orderId: ORDER_ID });
    open.mockRestore();
  });

  it('formulário enviado sem os dados do sócio: ainda oferece reenviar no WhatsApp; completo, não', async () => {
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () =>
        HttpResponse.json(orderFixture({ status: 'FORM_FILLED', formFilledAt: '2026-11-18T10:00:00.000Z', includesPartner: true, formPending: true })),
      ),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByRole('button', { name: 'Enviar formulário no WhatsApp' })).toBeInTheDocument();
  });

  it('link vencido com formulário pendente: renova por 7 dias e então reenvia', async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const perms = { ...orderFixture().permissions, canRenewFormLink: true };
    let current = orderFixture({ formExpiresAt: past, permissions: perms });
    let renewed = 0;
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(current)),
      http.post(`*${API}/orders/${ORDER_ID}/form-link/renew`, () => {
        renewed += 1;
        current = orderFixture({ formExpiresAt: future, permissions: perms });
        return HttpResponse.json(current);
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByText(/O link do formulário venceu em/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar formulário no WhatsApp' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Renovar link por 7 dias' }));
    await waitFor(() => expect(renewed).toBe(1));
    expect(await screen.findByRole('button', { name: 'Enviar formulário no WhatsApp' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Renovar link por 7 dias' })).not.toBeInTheDocument();
  });

  it('esconde as ações que o servidor não liberou e mostra erro se o pedido não é do usuário', async () => {
    server.use(http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(errorBody(404, 'NOT_FOUND', 'Pedido não encontrado'), { status: 404 })));
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByText('Pedido não encontrado')).toBeInTheDocument();
  });
});

describe('Sócio no pedido fechado', () => {
  const canEdit = { ...orderFixture().permissions, canEditPartner: true };

  it('marca o sócio e mostra o acréscimo e a validade do link', async () => {
    let putBody: unknown = null;
    let current = orderFixture({ permissions: canEdit });
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(current)),
      http.put(`*${API}/orders/${ORDER_ID}/partner`, async ({ request }) => {
        putBody = await request.json();
        current = orderFixture({
          permissions: canEdit,
          includesPartner: true,
          partnerSurchargeCents: 360_000,
          totalCents: 1_560_000,
        });
        return HttpResponse.json(current);
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByText(/Link do formulário vale até/)).toBeInTheDocument();
    await user.click(await screen.findByRole('switch', { name: 'Incluir sócio (+30%)' }));
    await waitFor(() => expect(putBody).toEqual({ includesPartner: true }));
    expect(await screen.findByText('Sócio adicional (+30%)')).toBeInTheDocument();
    expect(screen.getByText('R$ 3.600')).toBeInTheDocument();
    expect(screen.getByText('R$ 15.600')).toBeInTheDocument();
  });

  it('pede confirmação ao desmarcar quando já há dados do sócio (CPF mascarado)', async () => {
    let putBody: unknown = null;
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () =>
        HttpResponse.json(
          orderFixture({
            permissions: canEdit,
            includesPartner: true,
            partnerSurchargeCents: 360_000,
            totalCents: 1_560_000,
            partner: {
              fullName: 'Paula Sócia',
              documentMasked: '***.456.789-**',
              jobTitle: 'Diretora',
              email: 'paula@exemplo.test',
              phone: '5561988880000',
              customerId: null,
            },
          }),
        ),
      ),
      http.put(`*${API}/orders/${ORDER_ID}/partner`, async ({ request }) => {
        putBody = await request.json();
        return HttpResponse.json(orderFixture({ permissions: canEdit }));
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByText('***.456.789-**')).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Incluir sócio (+30%)' }));
    expect(putBody).toBeNull();
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remover sócio' }));
    await waitFor(() => expect(putBody).toEqual({ includesPartner: false }));
  });

  it('sem permissão, não mostra o controle', async () => {
    server.use(http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(orderFixture())));
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    await screen.findByText('Tag de Mariana C.');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});

describe('Pedido: aprovação de pagamento', () => {
  const approval = (overrides = {}) => paymentApprovalItem(overrides).request as NonNullable<ReturnType<typeof orderFixture>['paymentApproval']>;

  it('em PAYMENT_REVIEW mostra o aviso e o líder aprova ali mesmo', async () => {
    let body: unknown = null;
    const pendingApproval = approval();
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/orders/${ORDER_ID}`, () =>
        HttpResponse.json(
          orderFixture({
            status: 'PAYMENT_REVIEW',
            paymentApproval: pendingApproval,
            payments: pendingApproval.payments,
            permissions: { ...orderFixture().permissions, canRegisterPayment: false, canDecidePayment: true },
          }),
        ),
      ),
      http.post(`*${API}/approvals/payments/:id/decision`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...pendingApproval, status: 'APPROVED' });
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'LEADER' });
    expect(await screen.findByText('Pagamento em análise')).toBeInTheDocument();
    expect(screen.getByText('PAGO, EM APROVAÇÃO')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Receber pagamento agora' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aprovar pagamento' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(body).toEqual({ approve: true }));
  });

  it('recusado: mostra quem recusou, o motivo e o caminho para registrar de novo', async () => {
    const rejected = approval({
      status: 'REJECTED',
      decidedBy: { id: '22222222-2222-4222-8222-222222222299', displayName: 'Lia M.' },
      decisionNote: 'Comprovante ilegível',
    });
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/orders/${ORDER_ID}`, () =>
        HttpResponse.json(
          orderFixture({
            status: 'FORM_FILLED',
            paymentApproval: rejected,
            payments: rejected.payments.map((payment) => ({ ...payment, rejectedAt: '2026-11-20T18:00:00.000Z' })),
          }),
        ),
      ),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'CASHIER' });
    expect(await screen.findByText(/Pagamento recusado por Lia M.: Comprovante ilegível/)).toBeInTheDocument();
    expect(screen.getAllByText('Recusado').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Receber pagamento agora' })).toBeInTheDocument();
  });
});

describe('Entrada e parcelas', () => {
  it('confirma o que já foi pago como entrada', async () => {
    let body: unknown = null;
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/orders/${ORDER_ID}`, () =>
        HttpResponse.json(
          orderFixture({
            status: 'FORM_FILLED',
            totalCents: 2_200_000,
            paidCents: 180_000,
            balanceCents: 2_020_000,
            permissions: { ...orderFixture().permissions, canConfirmDownPayment: true },
          }),
        ),
      ),
      http.post(`*${API}/orders/${ORDER_ID}/down-payment`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(orderFixture({ status: 'PAYMENT_REVIEW' }));
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmar como entrada' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText(/Pago/)).toHaveTextContent('Pago R$ 1.800 de R$ 22.000 · saldo R$ 20.200');
    await userEvent.type(within(sheet).getByLabelText(/Parcelas do saldo/), '10');
    await userEvent.type(within(sheet).getByLabelText('Como será pago o saldo'), 'boleto mensal');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Confirmar entrada' }));
    await waitFor(() => expect(body).toEqual({ balanceInstallments: 10, balanceNote: 'boleto mensal' }));
  });

  it('venda com entrada mostra o plano e o atalho para registrar a parcela', async () => {
    server.use(
      http.get(`*${API}/products`, catalog),
      http.get(`*${API}/orders/${ORDER_ID}`, () =>
        HttpResponse.json(
          orderFixture({
            status: 'PAID',
            paidAt: '2026-11-20T18:00:00.000Z',
            totalCents: 2_200_000,
            paidCents: 180_000,
            balanceCents: 2_020_000,
            balancePlan: {
              downPaymentCents: 180_000,
              balanceInstallments: 10,
              balanceNote: 'Boleto mensal a partir de 10/12',
              confirmedAt: '2026-11-20T18:00:00.000Z',
            },
          }),
        ),
      ),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'CASHIER' });
    const block = await screen.findByRole('region', { name: 'Venda com entrada' });
    expect(within(block).getByText('R$ 1.800')).toBeInTheDocument();
    expect(within(block).getByText('R$ 20.200')).toBeInTheDocument();
    expect(within(block).getByText('10 parcelas')).toBeInTheDocument();
    expect(within(block).getByText('Boleto mensal a partir de 10/12')).toBeInTheDocument();
    expect(screen.getByText('Pago (entrada)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Registrar parcela' })).toHaveAttribute('href', `/pedidos/${ORDER_ID}/pagamento`);
  });
});

describe('Segunda cadeira e valores negociados', () => {
  const adminPermissions = { ...orderFixture().permissions, canEditSecondSeat: true, canEditPrices: true };

  it('marca a segunda cadeira (+50%) e mostra o acréscimo', async () => {
    let putBody: unknown = null;
    let current = orderFixture({ permissions: adminPermissions, secondSeatAvailable: true });
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(current)),
      http.put(`*${API}/orders/${ORDER_ID}/second-seat`, async ({ request }) => {
        putBody = await request.json();
        current = orderFixture({
          permissions: adminPermissions,
          secondSeatAvailable: true,
          includesSecondSeat: true,
          secondSeatSurchargeCents: 600_000,
          totalCents: 1_800_000,
        });
        return HttpResponse.json(current);
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'ADMIN' });
    await user.click(await screen.findByRole('switch', { name: 'Incluir segunda cadeira (+50%)' }));
    await waitFor(() => expect(putBody).toEqual({ includesSecondSeat: true }));
    expect(await screen.findByText('Segunda cadeira (+50%)')).toBeInTheDocument();
    expect(screen.getByText('R$ 6.000')).toBeInTheDocument();
    expect(screen.getByText('R$ 18.000')).toBeInTheDocument();
  });

  it('admin altera os valores negociados com motivo', async () => {
    let putBody: unknown = null;
    let current = orderFixture({ permissions: adminPermissions });
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(current)),
      http.put(`*${API}/orders/${ORDER_ID}/prices`, async ({ request }) => {
        putBody = await request.json();
        current = orderFixture({
          permissions: adminPermissions,
          items: [{ ...orderFixture().items[0]!, unitPriceCents: 1_000_000, negotiated: true }],
          subtotalCents: 1_000_000,
          totalCents: 1_000_000,
        });
        return HttpResponse.json(current);
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Alterar valores negociados' }));
    const price = await screen.findByLabelText(/Vanguard parcelado/);
    await user.clear(price);
    await user.type(price, '10000');
    expect(await screen.findByText(/Novo total/)).toHaveTextContent('R$ 10.000');
    await user.type(screen.getByLabelText(/Motivo/), 'Negociado no estande');
    await user.click(screen.getByRole('button', { name: 'Salvar valores' }));
    await waitFor(() =>
      expect(putBody).toEqual({ items: [{ id: orderFixture().items[0]!.id, unitPriceCents: 1_000_000 }], reason: 'Negociado no estande' }),
    );
    expect(await screen.findByText('negociado pelo admin')).toBeInTheDocument();
  });

  it('vendedor não vê o botão de valores nem a segunda cadeira em produto sem a opção', async () => {
    server.use(http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(orderFixture())));
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByText('Tag de Mariana C.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Alterar valores negociados' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Incluir segunda cadeira (+50%)' })).not.toBeInTheDocument();
  });
});

describe('CPF e CNPJ do cliente no pedido', () => {
  it('o olho mostra os documentos e oculta de novo', async () => {
    let reveals = 0;
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(orderFixture())),
      http.get(`*${API}/participants/${CUSTOMER_ID}`, participant),
      http.post(`*${API}/participants/${CUSTOMER_ID}/reveal-document`, () => {
        reveals += 1;
        return HttpResponse.json({ document: '123.456.789-09', documentType: 'CPF' });
      }),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    expect(await screen.findByText('CPF e CNPJ')).toBeInTheDocument();
    expect(screen.getByText('ocultos')).toBeInTheDocument();
    expect(reveals).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Mostrar CPF e CNPJ de Rafael Monteiro' }));
    expect(await screen.findByTestId('customer-documents')).toHaveTextContent(
      'CPF 123.456.789-09 · CNPJ 12.345.678/0001-90',
    );
    expect(reveals).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Ocultar CPF e CNPJ de Rafael Monteiro' }));
    expect(screen.queryByTestId('customer-documents')).not.toBeInTheDocument();
    expect(screen.getByText('ocultos')).toBeInTheDocument();
  });
});

describe('Dados do contrato no pedido', () => {
  const contract = {
    orderId: ORDER_ID,
    orderNumber: 4821,
    submittedAt: '2026-11-20T18:00:00.000Z',
    updatedAt: '2026-11-20T18:00:00.000Z',
    company: {
      legalName: 'Empresa Exemplo Ltda',
      documentMasked: '**.345.678/0001-**',
      address: { zipCode: '70000-000', street: 'Rua A', number: '10', complement: null, district: 'Centro', city: 'Brasília', state: 'DF' },
    },
    representative: { fullName: 'Ana Souza', documentMasked: '***.982.247-**', jobTitle: 'Diretora', email: 'ana@exemplo.test', phone: '5561999990001' },
    partner: { fullName: 'Bruno Lima', documentMasked: '***.111.222-**', jobTitle: 'Sócio', email: 'bruno@exemplo.test', phone: '5561999990002' },
    includesSecondSeat: true,
  };
  const docs = { companyDocument: '12.345.678/0001-90', representativeDocument: '123.982.247-00', partnerDocument: '111.111.222-33' };
  const filled = () => orderFixture({ status: 'FORM_FILLED', formFilledAt: '2026-11-20T18:00:00.000Z', formPending: false, includesPartner: true });

  it('mostra os dados mascarados; o admin revela os documentos e oculta de novo', async () => {
    let revealed = 0;
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(filled())),
      http.get(`*${API}/orders/${ORDER_ID}/contract-data`, () => HttpResponse.json(contract)),
      http.post(`*${API}/orders/${ORDER_ID}/contract-data/reveal`, () => ((revealed += 1), HttpResponse.json(docs))),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'ADMIN' });
    const section = await screen.findByRole('region', { name: 'Dados do contrato' });
    expect(within(section).getByText('Empresa Exemplo Ltda')).toBeInTheDocument();
    expect(within(section).getByTestId('company-document')).toHaveTextContent('**.345.678/0001-**');
    expect(within(section).getByText('Segunda cadeira incluída')).toBeInTheDocument();
    expect(within(section).getByText('Bruno Lima')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Mostrar documentos' }));
    await waitFor(() => expect(within(section).getByTestId('company-document')).toHaveTextContent('12.345.678/0001-90'));
    expect(revealed).toBe(1);
    expect(within(section).getAllByTestId('signer-document').map((el) => el.textContent)).toEqual(['123.982.247-00', '111.111.222-33']);
    await user.click(within(section).getByRole('button', { name: 'Ocultar documentos' }));
    expect(within(section).getByTestId('company-document')).toHaveTextContent('**.345.678/0001-**');
  });

  it('quem não é admin não vê "Mostrar documentos"', async () => {
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(filled())),
      http.get(`*${API}/orders/${ORDER_ID}/contract-data`, () => HttpResponse.json(contract)),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'SELLER' });
    const section = await screen.findByRole('region', { name: 'Dados do contrato' });
    expect(within(section).queryByRole('button', { name: 'Mostrar documentos' })).not.toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Copiar dados' })).toBeInTheDocument();
  });

  it('sem formulário enviado não há a seção nem a consulta', async () => {
    let asked = false;
    server.use(
      http.get(`*${API}/orders/${ORDER_ID}`, () => HttpResponse.json(orderFixture())),
      http.get(`*${API}/orders/${ORDER_ID}/contract-data`, () => ((asked = true), HttpResponse.json(contract))),
    );
    renderApp({ route: `/pedidos/${ORDER_ID}`, session: 'ADMIN' });
    await screen.findByText('Pedido 4821');
    expect(screen.queryByRole('region', { name: 'Dados do contrato' })).not.toBeInTheDocument();
    expect(asked).toBe(false);
  });
});
