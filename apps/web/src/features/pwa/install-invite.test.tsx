import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/test/render';
import { resetInviteForTests } from './install-invite-storage';
import { resetInstallPromptForTests } from './use-install-prompt';

const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile Safari/604.1';
const INSTAGRAM = `${IPHONE} Instagram 320.0`;
const DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
const KEY = 'credenciador:install-invite-until';

function setUa(ua: string, standalone = false, touch = 0) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: touch, configurable: true });
  window.matchMedia = (q: string) => ({
    matches: standalone && q.includes('standalone'),
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  });
}

async function wait() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1600);
  });
}

function fireInstallEvent(outcome: 'accepted' | 'dismissed') {
  const prompt = vi.fn(() => Promise.resolve());
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return prompt;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  resetInviteForTests();
});
afterEach(() => {
  vi.useRealTimers();
  resetInstallPromptForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

vi.setConfig({ testTimeout: 15_000 });

describe('Convite de instalação no celular', () => {
  it('Android com convite nativo: instala e não mostra mais', async () => {
    setUa(ANDROID);
    renderApp({ route: '/entrar', session: null });
    const prompt = fireInstallEvent('accepted');
    await wait();
    expect(await screen.findByText('Instale o HorsePass', {}, { timeout: 5000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Instalar agora' }));
    expect(prompt).toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument());
    expect(Number(localStorage.getItem(KEY))).toBeGreaterThan(Date.now() + 365 * 86400_000);
  });

  it('Android: instalação recusada fecha e adia', async () => {
    setUa(ANDROID);
    renderApp({ route: '/entrar', session: null });
    fireInstallEvent('dismissed');
    await wait();
    await userEvent.click(await screen.findByRole('button', { name: 'Instalar agora' }, { timeout: 5000 }));
    await vi.waitFor(() => expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument());
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it('iOS mostra as instruções e o link do passo a passo', async () => {
    setUa(IPHONE);
    renderApp({ route: '/entrar', session: null });
    await wait();
    expect(await screen.findByText('Toque em Compartilhar', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Escolha Adicionar à Tela de Início')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver passo a passo' })).toHaveAttribute('href', '/instalar');
  });

  it('navegador embutido orienta abrir no Safari/Chrome e copia o link', async () => {
    setUa(INSTAGRAM);
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderApp({ route: '/entrar', session: null });
    await wait();
    expect(
      await screen.findByText(/Abra no Safari ou no Chrome para instalar/, {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Copiar link/ }));
    expect(writeText).toHaveBeenCalled();
  });

  it('não mostra no desktop, instalado ou em rota excluída', async () => {
    setUa(DESKTOP);
    const a = renderApp({ route: '/entrar', session: null });
    await wait();
    expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument();
    a.unmount();

    setUa(ANDROID, true);
    const b = renderApp({ route: '/entrar', session: null });
    await wait();
    expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument();
    b.unmount();

    setUa(ANDROID);
    renderApp({ route: '/credenciamento', session: 'CREDENTIALER' });
    await wait();
    expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument();
  });

  it('"Agora não" persiste por 7 dias', async () => {
    setUa(IPHONE);
    const a = renderApp({ route: '/entrar', session: null });
    await wait();
    await userEvent.click(await screen.findByRole('button', { name: 'Agora não' }, { timeout: 5000 }));
    const until = Number(localStorage.getItem(KEY));
    expect(until).toBeGreaterThan(Date.now() + 6.9 * 86400_000);
    expect(until).toBeLessThan(Date.now() + 7.1 * 86400_000);
    a.unmount();
    resetInviteForTests();
    const b = renderApp({ route: '/entrar', session: null });
    await wait();
    expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument();
    b.unmount();
    resetInviteForTests();
    vi.setSystemTime(Date.now() + 7 * 86400_000 + 60_000);
    renderApp({ route: '/entrar', session: null });
    await wait();
    expect(await screen.findByText('Instale o HorsePass', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('iPadOS (Macintosh com toque) mostra os passos de iOS', async () => {
    setUa(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15',
      false,
      5,
    );
    renderApp({ route: '/entrar', session: null });
    await wait();
    expect(await screen.findByText('Toque em Compartilhar', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('tablet Android (sem Mobile) não mostra', async () => {
    setUa('Mozilla/5.0 (Linux; Android 14; SM-X700) AppleWebKit/537.36 Chrome/126.0 Safari/537.36');
    renderApp({ route: '/entrar', session: null });
    await wait();
    expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument();
  });

  it('/instalar não recebe o convite', async () => {
    setUa(IPHONE);
    renderApp({ route: '/instalar', session: null });
    await wait();
    expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument();
  });

  it('fullscreen e minimal-ui contam como instalado', async () => {
    setUa(ANDROID);
    const base = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => ({ ...base(q), matches: q.includes('display-mode: fullscreen') });
    renderApp({ route: '/entrar', session: null });
    await wait();
    expect(screen.queryByText('Instale o HorsePass')).not.toBeInTheDocument();
  });

  it('appinstalled grava a supressão permanente', () => {
    setUa(ANDROID);
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    expect(Number(localStorage.getItem(KEY))).toBeGreaterThan(Date.now() + 365 * 86400_000);
  });

  it('sem navigator.clipboard, copiar link avisa e mostra o endereço', async () => {
    setUa(INSTAGRAM);
    Object.defineProperty(window.navigator, 'clipboard', { value: undefined, configurable: true });
    renderApp({ route: '/entrar', session: null });
    await wait();
    await userEvent.click(await screen.findByRole('button', { name: /Copiar link/ }, { timeout: 5000 }));
    expect(await screen.findByText(window.location.origin)).toBeInTheDocument();
  });

  it('fecha ao ir para rota excluída e só reabre após o atraso', async () => {
    setUa(IPHONE);
    const { router } = renderApp({ route: '/entrar', session: null }) as unknown as {
      router: { navigate: (to: string) => Promise<void> };
    };
    await wait();
    expect(await screen.findByRole('dialog', {}, { timeout: 5000 })).toBeInTheDocument();
    resetInviteForTests();
    localStorage.clear();
    await act(async () => {
      await router.navigate('/instalar');
    });
    await wait();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(async () => {
      await router.navigate('/entrar');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await wait();
    expect(await screen.findByRole('dialog', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('localStorage indisponível não quebra', async () => {
    setUa(IPHONE);
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')!;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('negado', 'SecurityError');
      },
    });
    try {
      renderApp({ route: '/entrar', session: null });
      await wait();
      await userEvent.click(await screen.findByRole('button', { name: 'Agora não' }, { timeout: 5000 }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      // a folha entra em estado fechado (a animação de saída não depende do armazenamento)
      await vi.waitFor(
        () => expect(screen.queryByRole('dialog')?.getAttribute('data-state') ?? 'closed').toBe('closed'),
        {
          timeout: 4000,
        },
      );
    } finally {
      Object.defineProperty(window, 'localStorage', original);
    }
  });
});
