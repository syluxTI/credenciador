import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import NewAreaParticipantPage from '@/features/admin-customers/pages/NewAreaParticipantPage';
import NewCustomerPage from './pages/NewCustomerPage';
import { newCustomerPath, resolveNextPath, safeInternalPath } from './paths';

const CUSTOMER_ID = '55555555-5555-4555-8555-555555555551';
const TICKET_ID = '66666666-6666-4666-8666-666666666661';

describe('newCustomerPath', () => {
  it('monta o endereço com volta e destino e só aceita caminhos internos', () => {
    expect(newCustomerPath()).toBe('/clientes/novo');
    expect(newCustomerPath({ back: '/caixa', next: '/pedidos/novo?cliente=:customerId&direto=1' })).toBe(
      '/clientes/novo?voltar=%2Fcaixa&proximo=%2Fpedidos%2Fnovo%3Fcliente%3D%3AcustomerId%26direto%3D1',
    );
    expect(safeInternalPath('https://x.com')).toBeNull();
    expect(safeInternalPath('//x.com')).toBeNull();
    expect(safeInternalPath('/clientes')).toBe('/clientes');
    expect(resolveNextPath('/credenciamento/ingresso/:ticketId', { customerId: 'c', ticketId: 't' })).toBe(
      '/credenciamento/ingresso/t',
    );
  });
});

describe('NewCustomerPage', () => {
  it('exige só nome e CPF/CNPJ e mostra os erros sem chamar a API', async () => {
    let called = false;
    server.use(
      http.post('*/api/v1/customers', () => {
        called = true;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    renderWithProviders(<NewCustomerPage />, { session: 'SELLER' });
    await userEvent.click(await screen.findByTestId('new-customer-submit'));
    expect(await screen.findByText('Informe o nome completo')).toBeInTheDocument();
    expect(screen.getByText('Informe o CPF ou CNPJ')).toBeInTheDocument();
    expect(called).toBe(false);
  });

  it('cadastra com os dados completos (vendedor) e abre a ficha do cliente', async () => {
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post('*/api/v1/customers', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(
          { customerId: CUSTOMER_ID, ticketId: TICKET_ID, existingCustomer: false, checkedIn: true },
          { status: 201 },
        );
      }),
    );
    const { router } = renderWithProviders(<NewCustomerPage />, { session: 'SELLER' });
    await userEvent.type(screen.getByLabelText(/Nome completo/), 'Maria Souza');
    await userEvent.type(screen.getByLabelText(/CPF ou CNPJ/), '52998224725');
    await userEvent.type(screen.getByLabelText(/WhatsApp/), '(11) 98888-7777');
    await userEvent.type(screen.getByLabelText(/Empresa/), 'Souza Engenharia');
    await userEvent.click(screen.getByTestId('toggle-more'));
    await userEvent.type(screen.getByLabelText(/CNPJ da empresa/), '11.222.333/0001-81');
    await userEvent.type(screen.getByLabelText(/^CEP/), '01310-100');
    await userEvent.type(screen.getByLabelText(/Cidade/), 'São Paulo');
    await userEvent.click(screen.getByTestId('new-customer-submit'));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      name: 'Maria Souza',
      document: '52998224725',
      phone: '11988887777',
      email: null,
      company: 'Souza Engenharia',
      companyDocument: '11222333000181',
      jobTitle: null,
      tier: null,
      checkIn: true,
      address: { zipCode: '01310100', city: 'São Paulo', street: null },
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/clientes/${CUSTOMER_ID}`));
  });

  it('credenciador: ao salvar, abre o ingresso criado e respeita o destino da tela que chamou', async () => {
    server.use(
      http.post('*/api/v1/customers', () =>
        HttpResponse.json(
          { customerId: CUSTOMER_ID, ticketId: TICKET_ID, existingCustomer: true, checkedIn: false },
          { status: 201 },
        ),
      ),
    );
    const { router } = renderWithProviders(<NewCustomerPage />, {
      session: 'CREDENTIALER',
      route:
        '/clientes/novo?voltar=%2Fcredenciamento%2Fclientes&proximo=%2Fcredenciamento%2Fingresso%2F%3AticketId',
    });
    await userEvent.type(screen.getByLabelText(/Nome completo/), 'João Lima');
    await userEvent.type(screen.getByLabelText(/CPF ou CNPJ/), '52998224725');
    await userEvent.click(screen.getByTestId('new-customer-submit'));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/credenciamento/ingresso/${TICKET_ID}`));
  });

  it('mostra a mensagem da API quando o cadastro falha', async () => {
    server.use(
      http.post('*/api/v1/customers', () =>
        HttpResponse.json(
          { statusCode: 404, code: 'NOT_FOUND', message: 'Nenhum evento em operação.' },
          { status: 404 },
        ),
      ),
    );
    renderWithProviders(<NewCustomerPage />, { session: 'CASHIER' });
    await userEvent.type(screen.getByLabelText(/Nome completo/), 'João Lima');
    await userEvent.type(screen.getByLabelText(/CPF ou CNPJ/), '52998224725');
    await userEvent.click(screen.getByTestId('new-customer-submit'));
    expect(await screen.findByText('Nenhum evento em operação.')).toBeInTheDocument();
  });
});

describe('NewAreaParticipantPage', () => {
  it('exige só nome e área e abre o ingresso emitido para imprimir', async () => {
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post('*/api/v1/customers/participants', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ customerId: CUSTOMER_ID, ticketId: TICKET_ID, existingCustomer: false }, { status: 201 });
      }),
    );
    const { router } = renderWithProviders(<NewAreaParticipantPage />, { session: 'ADMIN' });
    await userEvent.click(await screen.findByTestId('area-participant-submit'));
    expect(await screen.findByText('Informe o nome completo')).toBeInTheDocument();
    expect(screen.getByText('Informe a área')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/Nome completo/), 'Ana Imprensa');
    await userEvent.type(screen.getByLabelText(/^Área/), 'Imprensa');
    await userEvent.click(screen.getByTestId('area-participant-submit'));
    await waitFor(() => expect(bodies).toEqual([{ name: 'Ana Imprensa', area: 'Imprensa' }]));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/credenciamento/ingresso/${TICKET_ID}`));
  });
});

