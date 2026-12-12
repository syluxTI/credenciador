import type { BadgeLabel } from '@credenciador/shared';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BadgeLabelView } from './BadgeLabelView';
import { recordPrintDialog } from './host-station';

const AREA_ID = 'badge-print-area';
const STYLE_ID = 'badge-print-style';
/** Limite de segurança para limpar a área quando o navegador não avisa o fim da impressão (afterprint). */
const CLEANUP_FALLBACK_MS = 60_000;
/** Quadro de espera antes de imprimir; aba em segundo plano não roda requestAnimationFrame. */
const FRAME_FALLBACK_MS = 100;
/** print() que demora mais que isso: a janela de impressão apareceu e esperou alguém (sem --kiosk-printing). */
export const PRINT_DIALOG_SUSPECT_MS = 2500;

/**
 * Regras de papel só enquanto há etiqueta para imprimir: fora disso, imprimir outra tela do app continua normal.
 * Uma etiqueta por página de 90 x 29 mm (fita DK-11201 de 29 x 90, deitada), sem margem.
 */
export const PRINT_CSS = `@media print {
  @page { size: 90mm 29mm; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > *:not(#${AREA_ID}) { display: none !important; }
  #${AREA_ID} { position: static !important; visibility: visible !important; }
}`;

let queue: Promise<void> = Promise.resolve();
let pendingCleanup: (() => void) | null = null;

/**
 * Imprime as etiquetas (uma por página, 90 x 29 mm) pelo navegador. Uma impressão por vez: check-ins seguidos não
 * misturam etiquetas. Monta a área de impressão no fim do body, espera a fonte e um quadro e chama window.print().
 * A área some no afterprint (no Chrome do computador ele chega antes de print() retornar) ou, se o navegador não
 * avisar, na próxima impressão ou depois de um limite de segurança. O navegador não informa se a impressora
 * imprimiu: resolve quando a chamada de impressão retorna.
 */
export function printLabels(labels: readonly BadgeLabel[]): Promise<void> {
  const job = queue.then(() => printNow(labels));
  queue = job.catch(() => undefined);
  return job;
}

async function printNow(labels: readonly BadgeLabel[]): Promise<void> {
  if (labels.length === 0) return;
  pendingCleanup?.();
  document.getElementById(AREA_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = PRINT_CSS;
  document.head.appendChild(style);
  const host = document.createElement('div');
  host.id = AREA_ID;
  document.body.appendChild(host);
  const root = createRoot(host);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanup = (): void => {
    if (pendingCleanup !== cleanup) return;
    pendingCleanup = null;
    clearTimeout(timer);
    window.removeEventListener('afterprint', cleanup);
    root.unmount();
    host.remove();
    style.remove();
  };
  pendingCleanup = cleanup;

  try {
    flushSync(() => {
      root.render(
        <>
          {labels.map((label) => (
            <BadgeLabelView
              key={label.ticketId}
              name={label.name}
              tier={label.tier}
              category={label.category}
              area={label.area ?? null}
              qrPayload={label.qrPayload}
            />
          ))}
        </>,
      );
    });
    await document.fonts?.ready;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
      setTimeout(resolve, FRAME_FALLBACK_MS);
    });
    window.addEventListener('afterprint', cleanup);
    // No Chrome, print() só retorna quando a janela de impressão fecha. Com --kiosk-printing não há janela e ele
    // volta logo; se demorou, alguém teve de confirmar: a tela do host avisa (a impressão deve ser sem ninguém).
    const started = performance.now();
    window.print();
    if (performance.now() - started > PRINT_DIALOG_SUSPECT_MS) recordPrintDialog();
  } catch (error) {
    cleanup();
    throw error;
  }
  if (pendingCleanup === cleanup) timer = setTimeout(cleanup, CLEANUP_FALLBACK_MS);
}
