import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';

const user = userEvent.setup();
const TOKEN = 'token-ficticio-de-teste-0123456789';

const person = { fullName: 'Rafael Monteiro', documentMasked: '***.456.789-**', hasDocumentOnFile: true, jobTitle: 'Diretor', email: 'rafael@exemplo.test', phone: '5561999990000' };
const prefill = {
  eventName: 'Evento Teste',
  orderNumber: 4821,
  status: 'CLOSED',
  sellerDisplayName: 'Mariana C.',
  items: [{ productName: 'Vanguard', logoKey: null, logoUrl: null, logoLightUrl: null, condition: 'INSTALLMENTS', unitPriceCents: 4_800_000 }],
  subtotalCents: 4_800_000,
  discountBps: 0,
  totalWithoutPartnerCents: 4_800_000,
  totalWithPartnerCents: 6_240_000,
  totalCents: 4_800_000,
  includesPartner: false,
  includesSecondSeat: false,
  secondSeatSurchargeCents: 0,
  partnerLocked: false,
  pendingPartnerData: false,
  prefill: {
    company: { document: '11222333000181', legalName: 'Empresa Exemplo Ltda', address: null },
    representative: person,
    partner: null,
  },
  submittedAt: null,
  editable: true,
  expiresAt: '2026-11-27T18:00:00.000Z',
};
const submitted = { orderNumber: 4821, submittedAt: '2026-11-20T18:00:00.000Z', totalCents: 4_800_000, includesPartner: false, paid: false, paymentOptions: ['CASHIER'] };
const cepResult = { kind: 'CEP', address: { zipCode: '70040900', street: 'Rua Exemplo', number: null, complement: null, district: 'Centro', city: 'Brasília', state: 'DF' } };

function useInspect(body: Record<string, unknown> = prefill) {
  server.use(http.post(`*${API}/public/order-form/inspect`, () => HttpResponse.json(body)));
}
function useSubmit(into: { body: { token: string; answers: Record<string, any> } | null }, response: Record<string, unknown> = submitted) {
  server.use(
    http.post(`*${API}/public/order-form/submit`, async ({ request }) => {
      into.body = (await request.json()) as never;
      return HttpResponse.json(response);
    }),
  );
}
async function fillAddress() {
  await user.type(screen.getByLabelText(/^CEP/), '70040900');
  await user.type(screen.getByLabelText(/^Número/), '10');
}

beforeEach(() => {
  window.location.hash = `#${TOKEN}`;
});
afterEach(() => {
  window.location.hash = '';
});

describe('Formulário público', () => {
  it('mostra mensagem clara quando o link é inválido', async () => {
    server.use(
      http.post(`*${API}/public/order-form/inspect`, () =>
        HttpResponse.json(errorBody(410, 'ORDER_FORM_INVALID', 'Este link não está mais disponível.'), { status: 410 }),
      ),
    );
    renderApp({ route: '/formulario', session: null });
    expect(await screen.findByText('Link indisponível')).toBeInTheDocument();
    expect(screen.getByText('Este link não está mais disponível.')).toBeInTheDocument();
  });

  it('preenche pelo CEP, aceita CPF em branco (há na base) e mostra a tela de dados recebidos sem "Pagar agora"', async () => {
    let inspectBody: unknown = null;
    const sent: { body: { token: string; answers: Record<string, any> } | null } = { body: null };
    server.use(
      http.post(`*${API}/public/order-form/inspect`, async ({ request }) => {
        inspectBody = await request.json();
        return HttpResponse.json(prefill);
      }),
      http.post(`*${API}/public/order-form/lookup`, () => HttpResponse.json(cepResult)),
    );
    useSubmit(sent);
    renderApp({ route: '/formulario', session: null });
    expect(await screen.findByDisplayValue('Rafael Monteiro')).toBeInTheDocument();
    expect(inspectBody).toEqual({ token: TOKEN });
    // CPF da base só mascarado (placeholder); WhatsApp da base com máscara
    expect(screen.getByPlaceholderText('***.456.789-**')).toBeInTheDocument();
    expect(screen.getByText(/Já temos o seu CPF/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('(61) 99999-0000')).toBeInTheDocument();
    expect(screen.getByText('Pedido 4821')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 48.000').length).toBeGreaterThan(0);

    // sem o endereço, não envia
    await user.click(screen.getByRole('button', { name: 'Enviar dados' }));
    expect(await screen.findByText('CEP inválido')).toBeInTheDocument();
    expect(sent.body).toBeNull();

    await fillAddress();
    expect(await screen.findByDisplayValue('Rua Exemplo')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Centro')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Brasília')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Enviar dados' }));

    expect(await screen.findByText('Dados recebidos, Rafael!')).toBeInTheDocument();
    expect(sent.body!.token).toBe(TOKEN);
    expect(sent.body!.answers).toMatchObject({
      company: { document: '11222333000181', address: { zipCode: '70040900', state: 'DF', number: '10' } },
      representative: { fullName: 'Rafael Monteiro' },
      includesPartner: false,
      acceptsTerms: true,
    });
    expect(sent.body!.answers.representative.document).toBeUndefined();
    expect(screen.getByText('Pagar no caixa do evento')).toBeInTheDocument();
    expect(screen.getByText(/Informe o pedido 4821/)).toBeInTheDocument();
    expect(screen.queryByText(/Pagar agora/)).not.toBeInTheDocument();
  });

  it('exige o CPF quando não há na base', async () => {
    useInspect({ ...prefill, prefill: { ...prefill.prefill, representative: { ...person, hasDocumentOnFile: false, documentMasked: null } } });
    server.use(http.post(`*${API}/public/order-form/lookup`, () => HttpResponse.json(cepResult)));
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    await fillAddress();
    await screen.findByDisplayValue('Rua Exemplo');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Enviar dados' }));
    expect(await screen.findByText('Informe o CPF')).toBeInTheDocument();
  });

  it('consulta o CNPJ ao digitar um CNPJ válido e preenche razão social e endereço', async () => {
    useInspect({ ...prefill, prefill: { ...prefill.prefill, company: { document: null, legalName: null, address: null } } });
    let cnpjBody: unknown = null;
    server.use(
      http.post(`*${API}/public/order-form/lookup`, async ({ request }) => {
        cnpjBody = await request.json();
        return HttpResponse.json({
          kind: 'CNPJ',
          company: {
            document: '11222333000181',
            legalName: 'Razão Consultada Ltda',
            tradeName: null,
            registrationStatus: 'ATIVA',
            address: { zipCode: '70040900', street: 'Rua da Receita', number: '55', complement: null, district: 'Asa', city: 'Brasília', state: 'DF' },
          },
        });
      }),
    );
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    await user.type(screen.getByLabelText(/^CNPJ/), '11222333000181');
    expect(await screen.findByDisplayValue('Razão Consultada Ltda')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Rua da Receita')).toBeInTheDocument();
    expect(screen.getByDisplayValue('55')).toBeInTheDocument();
    expect(cnpjBody).toEqual({ token: TOKEN, kind: 'CNPJ', value: '11222333000181' });
  });

  it('falha da consulta de CEP: aviso discreto e o que o cliente digitou fica', async () => {
    useInspect();
    server.use(
      http.post(`*${API}/public/order-form/lookup`, () =>
        HttpResponse.json(errorBody(503, 'SERVICE_UNAVAILABLE', 'Consulta indisponível'), { status: 503 }),
      ),
    );
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    await user.type(screen.getByLabelText(/^Rua/), 'Minha Rua');
    await user.type(screen.getByLabelText(/^CEP/), '70040900');
    expect(await screen.findByText(/Não foi possível consultar o CEP/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Minha Rua')).toBeInTheDocument();
  });

  it('sócio: mostra o novo total, pede os dados e envia com o sócio', async () => {
    useInspect();
    const sent: { body: { token: string; answers: Record<string, any> } | null } = { body: null };
    useSubmit(sent, { ...submitted, includesPartner: true, totalCents: 6_240_000 });
    server.use(http.post(`*${API}/public/order-form/lookup`, () => HttpResponse.json(cepResult)));
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    expect(screen.queryByLabelText(/^Nome completo do sócio/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Sim, incluir sócio' }));
    expect(screen.getByText('Sócio adicional (+30%)')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 62.400').length).toBeGreaterThan(1);
    await fillAddress();
    await screen.findByDisplayValue('Rua Exemplo');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Enviar dados' }));
    expect(await screen.findByText('Nome completo do sócio')).toBeInTheDocument();
    expect(sent.body).toBeNull();

    await user.type(screen.getByLabelText(/^Nome completo do sócio/), 'Paula Sócia');
    await user.type(screen.getByLabelText(/^CPF do sócio/), '52998224725');
    await user.type(screen.getByLabelText(/^Cargo do sócio/), 'Diretora');
    await user.type(screen.getByLabelText(/^E-mail do sócio/), 'paula@exemplo.test');
    await user.type(screen.getByLabelText(/^WhatsApp do sócio/), '61988880000');
    await user.click(screen.getByRole('button', { name: 'Enviar dados' }));
    expect(await screen.findByText('Dados recebidos, Rafael!')).toBeInTheDocument();
    expect(sent.body!.answers).toMatchObject({ includesPartner: true, partner: { fullName: 'Paula Sócia', document: '52998224725' } });
    expect(screen.getByText(/no do seu sócio para os dois assinarem/)).toBeInTheDocument();
  });

  it('logo oficial do produto no resumo; sem logo, o nome', async () => {
    useInspect({ ...prefill, items: [{ ...prefill.items[0], logoKey: 'vanguard' }] });
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    const summary = screen.getByRole('region', { name: 'Resumo do pedido' });
    expect(summary.querySelector('img, svg')).not.toBeNull();
    expect(summary).not.toHaveTextContent('Vanguard');
  });

  it('sócio pendente (marcado depois do envio): destaca a seção do sócio', async () => {
    useInspect({ ...prefill, includesPartner: true, pendingPartnerData: true, status: 'FORM_FILLED', totalCents: 6_240_000 });
    renderApp({ route: '/formulario', session: null });
    expect(await screen.findByText('Faltam os dados do sócio')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Nome completo do sócio/)).toBeInTheDocument();
  });

  it('sócio travado depois do pagamento: explica e não deixa mudar', async () => {
    useInspect({ ...prefill, partnerLocked: true, status: 'PAID' });
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    expect(screen.queryByRole('radio', { name: 'Sim, incluir sócio' })).not.toBeInTheDocument();
    expect(screen.getByText(/já há pagamento registrado/)).toBeInTheDocument();
  });

  it('desconto aprovado aparece no resumo e fecha a conta com o total da API', async () => {
    useInspect({ ...prefill, discountBps: 1000, totalCents: 4_320_000, totalWithoutPartnerCents: 4_320_000, totalWithPartnerCents: 5_616_000 });
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    expect(screen.getByText('Desconto (10%)')).toBeInTheDocument();
    expect(screen.getByText('− R$ 4.800')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 43.200').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('radio', { name: 'Sim, incluir sócio' }));
    // (48.000 + 14.400) − 10% = 56.160
    expect(screen.getByText('− R$ 6.240')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 56.160').length).toBeGreaterThan(0);
  });

  it('mostra o erro de campo devolvido pela API (422)', async () => {
    useInspect();
    server.use(
      http.post(`*${API}/public/order-form/lookup`, () => HttpResponse.json(cepResult)),
      http.post(`*${API}/public/order-form/submit`, () =>
        HttpResponse.json(
          { ...errorBody(422, 'VALIDATION_ERROR', 'Dados inválidos'), details: [{ path: 'answers.company.legalName', message: 'Razão social não confere' }] },
          { status: 422 },
        ),
      ),
    );
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    await fillAddress();
    await screen.findByDisplayValue('Rua Exemplo');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Enviar dados' }));
    expect(await screen.findByText('Razão social não confere')).toBeInTheDocument();
  });

  it('pedido já pago: a tela de dados recebidos confirma o pagamento', async () => {
    useInspect();
    const sent: { body: { token: string; answers: Record<string, any> } | null } = { body: null };
    useSubmit(sent, { ...submitted, paid: true, paymentOptions: [] });
    server.use(http.post(`*${API}/public/order-form/lookup`, () => HttpResponse.json(cepResult)));
    renderApp({ route: '/formulario', session: null });
    await screen.findByDisplayValue('Rafael Monteiro');
    await fillAddress();
    await screen.findByDisplayValue('Rua Exemplo');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Enviar dados' }));
    expect(await screen.findByText('Pagamento confirmado')).toBeInTheDocument();
    expect(screen.queryByText('Pagar no caixa do evento')).not.toBeInTheDocument();
  });

  it('avisa que o contrato já foi assinado e não mostra o formulário', async () => {
    server.use(http.post(`*${API}/public/order-form/inspect`, () => HttpResponse.json({ ...prefill, editable: false, submittedAt: '2026-11-20T18:00:00.000Z' })));
    renderApp({ route: '/formulario', session: null });
    expect(await screen.findByText('Contrato já assinado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar dados' })).not.toBeInTheDocument();
  });

  it('sem token no link, explica sem chamar a API', async () => {
    window.location.hash = '';
    renderApp({ route: '/formulario', session: null });
    expect(await screen.findByText('Link indisponível')).toBeInTheDocument();
  });
});
