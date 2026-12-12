import type { SseEventName, SsePayloads } from '@credenciador/shared';
import { createContext, useContext, useEffect, useRef } from 'react';
import type { SseClient } from './sse';

export const SseContext = createContext<SseClient | null>(null);

/** Assina um evento do tempo real enquanto o componente estiver montado (sem provedor, não faz nada). */
export function useSseEvent<K extends SseEventName>(name: K, handler: (payload: SsePayloads[K]) => void): void {
  const client = useContext(SseContext);
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!client) return;
    return client.subscribe(name, (payload) => latest.current(payload));
  }, [client, name]);
}
