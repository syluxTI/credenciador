import {
  SSE_EVENTS,
  SSE_PAYLOAD_SCHEMAS,
  type SseEventName,
  type SsePayloads,
} from '@credenciador/shared';
import { API_PREFIX, LOCAL_ONLY } from './api';
import { criarFonteLocal } from './local';

export const STREAM_PATH = `${API_PREFIX}/stream`;

type Handler<K extends SseEventName> = (payload: SsePayloads[K]) => void;
type AnyHandler = (payload: never) => void;

export interface SseClientOptions {
  /** Chamado a cada (re)conexão DEPOIS da primeira: a PWA invalida as consultas (não há replay). */
  onReconnect?: () => void;
  /** Conexão encerrada de vez pelo servidor (ex.: 401): o chamador confere a sessão. */
  onClosed?: () => void;
  /** Inicia a conexão (padrão: EventSource do navegador). */
  createSource?: (url: string) => EventSource;
  /** Espera (ms) entre tentativas quando o navegador desistiu de reconectar. */
  backoff?: (attempt: number) => number;
}

const defaultBackoff = (attempt: number) => Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));

/**
 * Cliente SSE único do app: uma conexão `GET /stream`, mensagens validadas pelo schema do contrato e entregues a
 * quem assinou. O EventSource reconecta sozinho em quedas de rede; quando o navegador desiste (resposta 401/5xx
 * fatal, readyState CLOSED) o cliente tenta de novo com espera crescente. Cada reconexão avisa `onReconnect`.
 */
export class SseClient {
  private source: EventSource | null = null;
  private readonly handlers = new Map<SseEventName, Set<AnyHandler>>();
  private everOpened = false;
  private needsResync = false;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;

  constructor(private readonly options: SseClientOptions = {}) {}

  get connected(): boolean {
    return this.source?.readyState === 1;
  }

  /** Assina um evento; devolve a função que cancela. */
  subscribe<K extends SseEventName>(name: K, handler: Handler<K>): () => void {
    const set = this.handlers.get(name) ?? new Set<AnyHandler>();
    set.add(handler);
    this.handlers.set(name, set);
    return () => {
      set.delete(handler);
    };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.source?.close();
    this.source = null;
    this.everOpened = false;
    this.needsResync = false;
    this.attempt = 0;
  }

  /** Aba voltou ao primeiro plano ou a rede voltou: garante a conexão e re-sincroniza se ela tinha caído. */
  nudge(): void {
    if (this.stopped) return;
    if (!this.source || this.source.readyState === 2) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.open();
    }
  }

  private open(): void {
    if (this.stopped) return;
    /*
     * VITRINE: o tempo real vem do barramento local em vez de `GET /stream`. Fora dela, a conexão
     * real é um EventSource comum — é esse caminho que os testes do cliente SSE exercitam.
     */
    if (!this.options.createSource && !LOCAL_ONLY && typeof EventSource === 'undefined') return;
    const padrao = LOCAL_ONLY
      ? () => criarFonteLocal()
      : (url: string) => new EventSource(url, { withCredentials: true });
    const create = this.options.createSource ?? padrao;
    const source = create(STREAM_PATH);
    this.source = source;
    source.onopen = () => {
      this.attempt = 0;
      if (this.everOpened && this.needsResync) this.options.onReconnect?.();
      this.everOpened = true;
      this.needsResync = false;
    };
    source.onerror = () => {
      // Qualquer queda faz perder mensagens: na próxima abertura as consultas são invalidadas.
      this.needsResync = true;
      if (source.readyState === 2 && !this.stopped) {
        // O navegador desistiu (ex.: 401). Tenta de novo com espera crescente e avisa o chamador.
        this.options.onClosed?.();
        const wait = (this.options.backoff ?? defaultBackoff)(this.attempt++);
        this.timer = setTimeout(() => this.open(), wait);
      }
    };
    for (const name of SSE_EVENTS) {
      source.addEventListener(name, (event) => this.dispatch(name, (event as MessageEvent<string>).data));
    }
  }

  private dispatch<K extends SseEventName>(name: K, raw: string): void {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = SSE_PAYLOAD_SCHEMAS[name].safeParse(json);
    if (!parsed.success) return;
    for (const handler of this.handlers.get(name) ?? []) (handler as Handler<K>)(parsed.data as SsePayloads[K]);
  }
}
