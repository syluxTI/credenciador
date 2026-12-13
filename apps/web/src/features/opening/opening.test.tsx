import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/test/render';
import { LOADING_MIN_MS, WELCOME_DURATION_MS } from './pages/WelcomePage';

describe('Abertura (Main)', () => {
  it('mostra marca, display, chamada, datas do evento e o botão Entrar', async () => {
    renderApp({ route: '/', session: null });
    expect(await screen.findByRole('img', { name: 'HorsePass' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Passe livre.' })).toBeInTheDocument();
    expect(screen.getByText('Credenciamento ao vivo')).toBeInTheDocument();
    expect(screen.getByText('De onde a gente enxerga o evento inteiro, ao vivo.')).toBeInTheDocument();
    expect(await screen.findByText('5 e 6 de dezembro')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/entrar');
  });
});

describe('Bem-vindo', () => {
  it('Carregando, depois "Boas-vindas ao Experience" com o nome, e some em 2,4 s rumo ao início', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { router } = renderApp({ route: '/bem-vindo', session: 'SELLER' });
      expect(await screen.findByRole('status', { name: 'Carregando o evento' })).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LOADING_MIN_MS + 50);
      });
      expect(await screen.findByText('Vera, bora fazer história hoje.')).toBeInTheDocument();
      expect(screen.getByText('Evento ativo · Dia 5')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/bem-vindo');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(WELCOME_DURATION_MS + 50);
      });
      await waitFor(() => expect(router.state.location.pathname).toBe('/inicio'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('"Entrar agora" pula direto ao início', async () => {
    const { router } = renderApp({ route: '/bem-vindo', session: 'CREDENTIALER' });
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar agora' }, { timeout: 4000 }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/inicio'));
  });

  it('sem sessão volta ao login', async () => {
    const { router } = renderApp({ route: '/bem-vindo', session: null });
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  });
});
