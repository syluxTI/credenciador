import { Injectable, Logger } from '@nestjs/common';

/** Eventos de domínio internos (sem import entre fatias): vendas → meta/ranking/avisos. */
export interface DomainEventMap {
  'sale.paid': { eventId: string; orderId: string };
  'goal.changed': { eventId: string };
  'order.changed': { orderId: string };
}
export type DomainEventName = keyof DomainEventMap;

type Listener<K extends DomainEventName> = (payload: DomainEventMap[K]) => void | Promise<void>;

/**
 * Barramento em memória. Os ouvintes rodam de forma assíncrona e isolada: um erro num ouvinte (síncrono ou
 * assíncrono) é registrado e nunca derruba, nem atrasa, quem emitiu. Emita DEPOIS do commit da transação.
 */
@Injectable()
export class DomainEvents {
  private readonly logger = new Logger(DomainEvents.name);
  private readonly listeners = new Map<DomainEventName, Set<Listener<DomainEventName>>>();

  emit<K extends DomainEventName>(name: K, payload: DomainEventMap[K]): void {
    setImmediate(() => {
      for (const listener of [...(this.listeners.get(name) ?? [])]) {
        try {
          Promise.resolve(listener(payload)).catch((error: unknown) => this.logFailure(name, error));
        } catch (error) {
          this.logFailure(name, error);
        }
      }
    });
  }

  /** Registra um ouvinte; devolve a função que o remove. */
  on<K extends DomainEventName>(name: K, listener: Listener<K>): () => void {
    const set = this.listeners.get(name) ?? new Set<Listener<DomainEventName>>();
    set.add(listener as Listener<DomainEventName>);
    this.listeners.set(name, set);
    return () => {
      set.delete(listener as Listener<DomainEventName>);
    };
  }

  private logFailure(name: string, error: unknown): void {
    this.logger.error(`Falha ao tratar o evento "${name}": ${error instanceof Error ? error.message : 'erro'}`);
  }
}
