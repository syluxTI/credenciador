import { useCallback, useSyncExternalStore } from 'react';
import { markInstalled } from './install-invite-storage';

/** Evento não padronizado (Chrome/Edge/Samsung Internet): guarda o convite de instalação. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallPlatform = 'ios' | 'android' | 'desktop';

interface InstallState {
  deferred: BeforeInstallPromptEvent | null;
  installed: boolean;
}

let state: InstallState = { deferred: null, installed: false };
const listeners = new Set<() => void>();
let captured = false;

function setState(next: Partial<InstallState>): void {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

/** Registra uma única vez os eventos globais (o convite pode disparar antes de a tela existir). */
export function captureInstallPrompt(): void {
  if (captured || typeof window === 'undefined') return;
  captured = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    setState({ deferred: event as BeforeInstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => {
    markInstalled();
    setState({ deferred: null, installed: true });
  });
}
captureInstallPrompt();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Aberto como aplicativo instalado (Android/desktop: display-mode; iOS: navigator.standalone). */
export function detectStandalone(): boolean {
  try {
    const nav = navigator as Navigator & { standalone?: boolean };
    return (
      window.matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)')
        .matches || nav.standalone === true
    );
  } catch {
    return false;
  }
}

/**
 * Navegador embutido de outro app (Instagram, Facebook, Line, WebView Android): não instala o app nem guarda
 * o ingresso para uso sem internet. Detecção por user agent (docs/04 §8.9).
 */
export function detectEmbeddedBrowser(ua: string = navigator.userAgent): boolean {
  return /Instagram|FBAN|FBAV|FB_IAB|Line\/|WhatsApp|LinkedInApp|TikTok|musical_ly|Bytedance|Snapchat|; wv\)/i.test(
    ua,
  );
}

export function detectPlatform(): InstallPlatform {
  const ua = navigator.userAgent;
  // iPadOS 13+ se apresenta como Mac: distingue pelo toque.
  const iPadAsMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || iPadAsMac) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}

/** Celular (iOS ou Android): userAgentData.mobile ou user agent; desktop e iPadOS em modo desktop com toque seguem a regra do iOS. */
export function detectMobile(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (nav.userAgentData?.mobile === true) return true;
  const ua = navigator.userAgent;
  const iPadAsMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  return /iPhone|iPod|iPad/.test(ua) || iPadAsMac || (/Android/.test(ua) && /Mobile/.test(ua));
}

export interface UseInstallPromptResult {
  platform: InstallPlatform;
  /** Já está rodando como aplicativo instalado. */
  standalone: boolean;
  /** O navegador ofereceu o convite nativo: "Instalar agora" funciona. */
  canPrompt: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

export function useInstallPrompt(): UseInstallPromptResult {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
  const promptInstall = useCallback(async () => {
    const event = state.deferred;
    if (!event) return 'unavailable' as const;
    await event.prompt();
    const { outcome } = await event.userChoice;
    // O convite só pode ser usado uma vez.
    if (outcome === 'accepted') markInstalled();
    setState({ deferred: null, installed: outcome === 'accepted' });
    return outcome;
  }, []);
  return {
    platform: detectPlatform(),
    standalone: snapshot.installed || detectStandalone(),
    canPrompt: snapshot.deferred !== null,
    promptInstall,
  };
}

/** Somente testes: reinicia o estado global do convite. */
export function resetInstallPromptForTests(): void {
  state = { deferred: null, installed: false };
  listeners.forEach((listener) => listener());
}
