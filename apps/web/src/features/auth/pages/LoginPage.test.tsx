import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { sessionFixture } from '@/test/fixtures';
import { errorBody, server } from '@/test/server';

const user = userEvent.setup();

async function fillAndSubmit(identifier: string, password: string) {
  await user.type(await screen.findByLabelText(/^CPF, WhatsApp ou e-mail/i), identifier);
  await user.type(screen.getByLabelText(/^Senha/i), password);
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
}

describe('LoginPage', () => {
  it('mostra o formulário único (CPF, WhatsApp ou e-mail) e o nome do evento, sem fluxo de cliente', async () => {
    renderApp({ route: '/entrar', session: null });
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'HorsePass' })).toBeInTheDocument();
    expect(await screen.findByText('Congresso Teste 2026')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Primeiro Acesso/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Esqueci/ })).not.toBeInTheDocument();
  });

  it('valida campos obrigatórios antes de chamar a API', async () => {
    let called = false;
    server.use(http.post('*/api/v1/auth/login', () => ((called = true), HttpResponse.json({}))));
    renderApp({ route: '/entrar', session: null });
    await user.click(await screen.findByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText('Informe seu CPF, WhatsApp ou e-mail')).toBeInTheDocument();
    expect(called).toBe(false);
  });

  it.each([
    ['CPF', '123.456.789-09'],
    ['WhatsApp', '(61) 99812-3344'],
    ['e-mail', 'ana@example.com'],
  ])('envia %s como identificador e segue para o Bem-vindo', async (_label, identifier) => {
    let body: unknown;
    server.use(
      http.post('*/api/v1/auth/login', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(sessionFixture(['SELLER', 'CASHIER']));
      }),
    );
    const { router } = renderApp({ route: '/entrar', session: null });
    await fillAndSubmit(identifier, 'senha-segura-123');
    await waitFor(() => expect(router.state.location.pathname).toBe('/bem-vindo'));
    expect(body).toEqual({ identifier, password: 'senha-segura-123' });
  });

  it('volta ao destino original (?next=) quando a sessão expirou numa tela', async () => {
    server.use(http.post('*/api/v1/auth/login', () => HttpResponse.json(sessionFixture('SELLER'))));
    const { router } = renderApp({ route: '/entrar?next=%2Fvendas', session: null });
    await fillAndSubmit('vera@example.com', 'senha-segura-123');
    await waitFor(() => expect(router.state.location.pathname).toBe('/vendas'));
  });

  it('senha temporária leva a /alterar-senha', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(sessionFixture('SELLER', { mustChangePassword: true })),
      ),
    );
    const { router } = renderApp({ route: '/entrar', session: null });
    await fillAndSubmit('vera@example.com', 'temporaria-1');
    await waitFor(() => expect(router.state.location.pathname).toBe('/alterar-senha'));
  });

  it.each([
    ['INVALID_CREDENTIALS', 401, /incorretos/],
    ['ACCOUNT_BLOCKED', 403, /bloqueado/],
    ['ACCOUNT_DISABLED', 403, /desativada/],
    ['ACCOUNT_PENDING_INVITE', 403, /Abra o link do convite que você recebeu/],
  ] as const)('mostra mensagem amigável para %s', async (code, status, text) => {
    server.use(
      http.post('*/api/v1/auth/login', () => HttpResponse.json(errorBody(status, code, 'x'), { status })),
    );
    renderApp({ route: '/entrar', session: null });
    await fillAndSubmit('vera@example.com', 'qualquer');
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('quem já está logado e abre /entrar vai ao início', async () => {
    const { router } = renderApp({ route: '/entrar', session: 'CREDENTIALER' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/inicio'));
  });
});
