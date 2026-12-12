import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/test/render';
import { resetInstallPromptForTests } from './use-install-prompt';

afterEach(() => {
  resetInstallPromptForTests();
  vi.unstubAllGlobals();
});

describe('Instalar o aplicativo', () => {
  it('mostra as instruções por plataforma', async () => {
    renderApp({ route: '/instalar' });
    expect(await screen.findByRole('heading', { name: 'Instalar o aplicativo' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'iPhone e iPad' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Android' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Computador' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'iPhone e iPad' }));
    expect(screen.getByText('Adicionar à Tela de Início')).toBeInTheDocument();
  });

  it('oferece "Instalar agora" quando o navegador dispara o convite', async () => {
    renderApp({ route: '/instalar' });
    await screen.findByRole('heading', { name: 'Instalar o aplicativo' });
    expect(screen.queryByRole('button', { name: 'Instalar agora' })).not.toBeInTheDocument();

    const prompt = vi.fn(() => Promise.resolve());
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });
    act(() => {
      window.dispatchEvent(event);
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Instalar agora' }));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });
});
