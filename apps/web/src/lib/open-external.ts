import { detectStandalone } from '@/features/pwa/use-install-prompt';

/**
 * Navegar na própria janela só no app instalado no Android: é lá que a nova aba virava about:blank. No iPhone
 * instalado, a mesma janela não tem botão de voltar (o comprovante prenderia a pessoa), e no computador a nova
 * aba funciona: nesses casos segue a nova aba.
 */
function stayInWindow(): boolean {
  if (!detectStandalone()) return false;
  try {
    return /Android/i.test(navigator.userAgent);
  } catch {
    return false;
  }
}

/**
 * Abre um link externo (WhatsApp, comprovante) sem deixar janela em branco.
 * - App instalado no Android (standalone): navega na própria janela. O Android entrega o wa.me ao WhatsApp e o
 *   app continua onde estava; abrir nova aba criaria uma aba vazia (about:blank).
 * - Demais casos (navegador comum, iPhone, computador): nova aba com noopener.
 * Chamar SEMPRE dentro do toque (síncrono), com a URL já pronta. Nunca abre janela vazia.
 */
export function openExternal(url: string): void {
  if (stayInWindow()) {
    window.location.href = url;
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Para âncoras: no app instalado no Android, o clique navega na própria janela; nos demais, nova aba. */
export function externalLinkProps(): { target?: '_blank'; rel?: string } {
  return stayInWindow() ? {} : { target: '_blank', rel: 'noopener noreferrer' };
}
