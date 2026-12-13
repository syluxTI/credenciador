import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { sessionFixture } from '@/test/fixtures';
import { renderApp } from '@/test/render';
import { errorBody, server } from '@/test/server';

const user = userEvent.setup();
const TOKEN = 'a'.repeat(43);
const preview = {
  firstName: 'Mariana',
  displayName: 'Mariana C.',
  roles: ['SELLER', 'CASHIER'],
  teamName: null,
  eventName: 'Experience',
  replacesPassword: false,
  expiresAt: '2026-11-22T10:00:00.000Z',
};

afterEach(() => window.history.replaceState(null, '', '/'));

function openInvite(hash = `#${TOKEN}`) {
  window.history.replaceState(null, '', `/convite${hash}`);
  return renderApp({ route: `/convite${hash}`, session: null });
}

describe('InviteAcceptPage (Acesso)', () => {
  it('inspeciona o token do fragmento, mostra "Olá, Mariana." e tira o token da barra de endereço', async () => {
    let sent: unknown;
    server.use(
      http.post('*/api/v1/auth/invite/inspect', async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(preview);
      }),
    );
    openInvite();
    expect(await screen.findByRole('heading', { name: 'Olá, Mariana.' })).toBeInTheDocument();
    expect(screen.getByText(/Vendedor e Caixa/)).toBeInTheDocument();
    expect(screen.getByText(/adicione o HorsePass à tela de início/)).toBeInTheDocument();
    expect(sent).toEqual({ token: TOKEN });
    await waitFor(() => expect(window.location.hash).toBe(''));
  });

  it('cria a senha, abre a sessão e segue para o Bem-vindo', async () => {
    let accepted: unknown;
    server.use(
      http.post('*/api/v1/auth/invite/inspect', () => HttpResponse.json(preview)),
      http.post('*/api/v1/auth/invite/accept', async ({ request }) => {
        accepted = await request.json();
        return HttpResponse.json(sessionFixture(['SELLER', 'CASHIER']), { status: 201 });
      }),
    );
    const { router } = openInvite();
    await user.type(await screen.findByLabelText(/^Crie uma senha/), 'minha-senha-forte-1');
    await user.type(screen.getByLabelText(/^Repita a senha/), 'minha-senha-forte-1');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/bem-vindo'));
    expect(accepted).toEqual({
      token: TOKEN,
      password: 'minha-senha-forte-1',
      passwordConfirmation: 'minha-senha-forte-1',
    });
  });

  it('senhas diferentes não chamam a API', async () => {
    let called = false;
    server.use(
      http.post('*/api/v1/auth/invite/inspect', () => HttpResponse.json(preview)),
      http.post('*/api/v1/auth/invite/accept', () => ((called = true), HttpResponse.json({}))),
    );
    openInvite();
    await user.type(await screen.findByLabelText(/^Crie uma senha/), 'minha-senha-forte-1');
    await user.type(screen.getByLabelText(/^Repita a senha/), 'outra-senha-forte-2');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText('As senhas não conferem')).toBeInTheDocument();
    expect(called).toBe(false);
  });

  it('com foto escolhida: aceita o convite e envia a foto por PUT /profile/photo', async () => {
    let photoMethod = '';
    server.use(
      http.post('*/api/v1/auth/invite/inspect', () => HttpResponse.json(preview)),
      http.post('*/api/v1/auth/invite/accept', () => HttpResponse.json(sessionFixture('SELLER'), { status: 201 })),
      http.put('*/api/v1/profile/photo', ({ request }) => {
        photoMethod = request.method;
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    // a foto vem pronta (JPEG pequeno passa sem recompressão)
    const { router } = openInvite();
    await screen.findByRole('button', { name: 'Adicionar foto de perfil' });
    const file = new File([new Uint8Array(4)], 'eu.jpg', { type: 'image/jpeg' });
    window.URL.createObjectURL = () => 'blob:preview';
    window.URL.revokeObjectURL = () => undefined;
    Object.defineProperty(globalThis, 'createImageBitmap', {
      configurable: true,
      value: () => Promise.resolve({ width: 100, height: 100, close: () => undefined }),
    });
    await user.upload(await screen.findByTestId('photo-gallery'), file);
    await user.type(screen.getByLabelText(/^Crie uma senha/), 'minha-senha-forte-1');
    await user.type(screen.getByLabelText(/^Repita a senha/), 'minha-senha-forte-1');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(photoMethod).toBe('PUT'));
    // falha da foto não trava o acesso
    await waitFor(() => expect(router.state.location.pathname).toBe('/bem-vindo'));
  });

  it('convite inválido, usado ou expirado mostra tela amigável com volta ao login', async () => {
    server.use(
      http.post('*/api/v1/auth/invite/inspect', () =>
        HttpResponse.json(errorBody(410, 'INVITE_INVALID', 'x'), { status: 410 }),
      ),
    );
    openInvite();
    expect(await screen.findByRole('heading', { name: 'Convite indisponível' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para o login' })).toHaveAttribute('href', '/entrar');
  });

  it('sem token no link, nem chama a API', async () => {
    let called = false;
    server.use(http.post('*/api/v1/auth/invite/inspect', () => ((called = true), HttpResponse.json(preview))));
    openInvite('');
    expect(await screen.findByRole('heading', { name: 'Convite indisponível' })).toBeInTheDocument();
    expect(called).toBe(false);
  });
});
