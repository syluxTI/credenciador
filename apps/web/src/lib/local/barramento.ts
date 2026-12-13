import type { SseEventName, SsePayloads } from '@credenciador/shared';

/**
 * Barramento local que ocupa o lugar do SSE (`GET /stream`).
 *
 * As telas continuam assinando os mesmos eventos do contrato; quem os emite agora são os próprios
 * manipuladores locais, logo depois de gravar no localStorage. Nenhuma conexão de rede é aberta.
 */

type Ouvinte = (nome: SseEventName, dado: unknown) => void;

const ouvintes = new Set<Ouvinte>();

/** Emite um evento do contrato para todas as "conexões" locais abertas. */
export function emitir<K extends SseEventName>(nome: K, dado: SsePayloads[K]): void {
  for (const ouvinte of [...ouvintes]) ouvinte(nome, dado);
}

function assinar(fn: Ouvinte): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

type OuvinteDom = (evento: MessageEvent<string>) => void;

/**
 * EventSource local: entrega a mesma superfície que o `SseClient` usa (readyState, onopen,
 * onerror, addEventListener, close), sem abrir nada. Abre no próximo tique e nunca cai.
 */
export class FonteLocal implements Pick<EventSource, 'readyState' | 'close'> {
  readyState = 0;
  onopen: ((this: EventSource, ev: Event) => unknown) | null = null;
  onerror: ((this: EventSource, ev: Event) => unknown) | null = null;

  private readonly porEvento = new Map<string, Set<OuvinteDom>>();
  private readonly cancelar: () => void;

  constructor() {
    this.cancelar = assinar((nome, dado) => {
      const alvo = this.porEvento.get(nome);
      if (!alvo || this.readyState !== 1) return;
      const evento = new MessageEvent(nome, { data: JSON.stringify(dado) });
      for (const fn of [...alvo]) fn(evento);
    });
    // A "conexão" abre fora da pilha atual, como um EventSource de verdade.
    setTimeout(() => {
      if (this.readyState === 2) return;
      this.readyState = 1;
      this.onopen?.call(this as unknown as EventSource, new Event('open'));
    }, 0);
  }

  addEventListener(nome: string, fn: EventListenerOrEventListenerObject): void {
    const alvo = this.porEvento.get(nome) ?? new Set<OuvinteDom>();
    alvo.add(fn as OuvinteDom);
    this.porEvento.set(nome, alvo);
  }

  removeEventListener(nome: string, fn: EventListenerOrEventListenerObject): void {
    this.porEvento.get(nome)?.delete(fn as OuvinteDom);
  }

  close(): void {
    this.readyState = 2;
    this.porEvento.clear();
    this.cancelar();
  }
}

/** Fábrica passada ao SseClient no lugar do EventSource do navegador. */
export function criarFonteLocal(): EventSource {
  return new FonteLocal() as unknown as EventSource;
}
