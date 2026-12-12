import type { Profile } from '@credenciador/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

const user = userEvent.setup();

const profile: Profile = {
  id: '22222222-2222-4222-8222-222222222223',
  roles: ['SELLER', 'CASHIER'],
  status: 'ACTIVE',
  name: 'Vera Vendedora',
  displayName: 'Vera V.',
  firstName: 'Vera',
  cpfMasked: '***.456.789-**',
  whatsapp: '5561998123344',
  email: 'vera@example.com',
  photoUrl: null,
  teamName: 'Time Azul',
  leader: { id: '22222222-2222-4222-8222-222222222224', displayName: 'Lia L.' },
  preferences: { notifyEachSale: true, notifyMilestone: false },
  mustChangePassword: false,
  passwordChangedAt: null,
  lastLoginAt: '2026-11-16T10:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const sessionsBody = {
  items: [
    { id: '33333333-3333-4333-8333-333333333331', current: true, device: 'Chrome em Linux', ip: '127.0.0.1', createdAt: '2026-11-16T10:00:00.000Z', lastSeenAt: '2026-11-16T10:00:00.000Z', expiresAt: '2026-12-16T10:00:00.000Z' },
    { id: '33333333-3333-4333-8333-333333333332', current: false, device: 'Safari em iOS', ip: null, createdAt: '2026-11-15T10:00:00.000Z', lastSeenAt: '2026-11-15T10:00:00.000Z', expiresAt: '2026-12-16T10:00:00.000Z' },
  ],
};

function serve(extra: Parameters<typeof server.use> = []) {
  server.use(
    http.get('*/api/v1/profile', () => HttpResponse.json(profile)),
    http.get('*/api/v1/profile/sessions', () => HttpResponse.json(sessionsBody)),
    ...extra,
  );
}

describe('ProfilePage', () => {
  it('mostra dados, perfis, CPF mascarado, WhatsApp formatado, time e líder (sem edição pelo usuário)', async () => {
    serve();
    renderApp({ route: '/perfil', session: ['SELLER', 'CASHIER'] });
    expect(await screen.findByText('***.456.789-**')).toBeInTheDocument();
    expect(screen.getByText('Vendedor')).toBeInTheDocument();
    expect(screen.getByText('Caixa')).toBeInTheDocument();
    expect(screen.getByText('(61) 99812-3344')).toBeInTheDocument();
    expect(screen.getByText('Time Azul')).toBeInTheDocument();
    expect(screen.getByText('Lia L.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Editar/ })).not.toBeInTheDocument();
  });

  it('preferências de aviso: PATCH /profile/preferences com o campo alterado', async () => {
    let patched: unknown;
    serve([
      http.patch('*/api/v1/profile/preferences', async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json({ ...profile, preferences: { notifyEachSale: true, notifyMilestone: true } });
      }),
    ]);
    renderApp({ route: '/perfil', session: 'SELLER' });
    const milestone = await screen.findByRole('switch', { name: 'Avisar quando a meta bater um marco' });
    expect(milestone).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Avisar a cada venda paga' })).toBeChecked();
    await user.click(milestone);
    await waitFor(() => expect(patched).toEqual({ notifyMilestone: true }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Avisar quando a meta bater um marco' })).toBeChecked());
  });

  it('sem suporte a push no navegador, explica e mantém o interruptor desligado', async () => {
    serve();
    renderApp({ route: '/perfil', session: 'SELLER' });
    const push = await screen.findByRole('switch', { name: 'Receber avisos neste aparelho' });
    expect(push).toBeDisabled();
    expect(push).not.toBeChecked();
    expect(screen.getByText(/não recebe avisos fora do app/)).toBeInTheDocument();
  });

  it('lista sessões, encerra uma com confirmação e muda o tema', async () => {
    let revoked = '';
    serve([
      http.delete('*/api/v1/profile/sessions/:id', ({ params }) => {
        revoked = String(params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    ]);
    renderApp({ route: '/perfil', session: 'SELLER' });
    expect(await screen.findByText('Safari em iOS')).toBeInTheDocument();
    expect(screen.getByText('Este aparelho')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Encerrar' }));
    await user.click(await screen.findByRole('button', { name: 'Encerrar sessão' }));
    await waitFor(() => expect(revoked).toBe('33333333-3333-4333-8333-333333333332'));

    await user.click(await screen.findByRole('radio', { name: 'Escuro' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Escuro' })).toBeChecked());
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('remove a foto com confirmação (DELETE /profile/photo)', async () => {
    let deleted = false;
    server.use(
      http.get('*/api/v1/profile', () => HttpResponse.json({ ...profile, photoUrl: '/api/v1/files/abc' })),
      http.get('*/api/v1/profile/sessions', () => HttpResponse.json(sessionsBody)),
      http.delete('*/api/v1/profile/photo', () => {
        deleted = true;
        return HttpResponse.json(profile);
      }),
    );
    renderApp({ route: '/perfil', session: 'SELLER' });
    await user.click(await screen.findByRole('button', { name: 'Remover foto' }));
    await user.click(await screen.findByRole('button', { name: 'Remover foto', hidden: false }));
    await waitFor(() => expect(deleted).toBe(true));
  });

  it('"Sair" pede confirmação, encerra a sessão e volta ao login', async () => {
    let loggedOut = false;
    serve([
      http.post('*/api/v1/auth/logout', () => {
        loggedOut = true;
        return new HttpResponse(null, { status: 204 });
      }),
    ]);
    const { router } = renderApp({ route: '/perfil', session: 'SELLER' });
    await user.click(await screen.findByRole('button', { name: 'Sair' }));
    const buttons = await screen.findAllByRole('button', { name: 'Sair' });
    await user.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(loggedOut).toBe(true));
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    // Regressão: sem ?next=/perfil (o próximo login vai para o início do perfil; admin no computador, o painel).
    expect(router.state.location.search).toBe('');
  });

  it('erro ao carregar oferece tentar novamente', async () => {
    server.use(
      http.get('*/api/v1/profile', () => new HttpResponse(null, { status: 500 })),
      http.get('*/api/v1/profile/sessions', () => HttpResponse.json(sessionsBody)),
    );
    renderApp({ route: '/perfil', session: 'ADMIN' });
    expect(await screen.findByRole('button', { name: /Tentar novamente/ })).toBeInTheDocument();
  });
});
