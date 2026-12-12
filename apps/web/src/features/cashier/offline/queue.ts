import type { RegisterPaymentResponse } from '@credenciador/shared';
import { isApiError } from '@/lib/api';
import { getPaymentQueueStore, type PaymentQueueStore, type QueuedPayment } from './queue-store';
import { sendPayment } from './send-payment';

type Listener = () => void;
const listeners = new Set<Listener>();

/** Avisa os componentes que a fila mudou. */
export function notifyQueueChanged(): void {
  for (const listener of listeners) listener();
}
export function subscribeQueue(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface FlushResult {
  sent: RegisterPaymentResponse[];
  failed: number;
  /** Parou por falta de rede, erro do servidor ou sessão expirada (volta a tentar depois). */
  interrupted: boolean;
}

type Sender = (entry: QueuedPayment) => Promise<RegisterPaymentResponse>;

let flushing: Promise<FlushResult> | null = null;

/** Há um reenvio em andamento? (snapshot para useSyncExternalStore) */
export function isFlushing(): boolean {
  return flushing !== null;
}

/**
 * Reenvia, em ordem, os pagamentos pendentes de `userId`. Sem rede, 5xx ou 401 a fila para e tenta de novo depois;
 * recusa do servidor (4xx) marca a entrada como FAILED com o motivo e segue para a próxima. Uma execução por vez.
 */
export function flushQueue(
  userId: string,
  options: { store?: PaymentQueueStore; send?: Sender } = {},
): Promise<FlushResult> {
  if (flushing) return flushing;
  const store = options.store ?? getPaymentQueueStore();
  const send = options.send ?? ((entry) => sendPayment(entry));
  flushing = (async (): Promise<FlushResult> => {
    await Promise.resolve();
    const result: FlushResult = { sent: [], failed: 0, interrupted: false };
    const entries = (await store.list()).filter((entry) => entry.userId === userId && entry.state === 'PENDING');
    for (const entry of entries) {
      try {
        result.sent.push(await send(entry));
        await store.remove(entry.clientRequestId);
      } catch (error) {
        if (isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 401) {
          result.failed += 1;
          await store.put({
            ...entry,
            attempts: entry.attempts + 1,
            state: 'FAILED',
            errorCode: error.code,
            errorMessage: error.message,
          });
          continue;
        }
        await store.put({ ...entry, attempts: entry.attempts + 1 });
        result.interrupted = true;
        break;
      }
    }
    notifyQueueChanged();
    return result;
  })().finally(() => {
    flushing = null;
    notifyQueueChanged();
  });
  notifyQueueChanged();
  return flushing;
}

/** Guarda um pagamento para enviar depois (sem internet). */
export async function enqueuePayment(entry: QueuedPayment, store: PaymentQueueStore = getPaymentQueueStore()): Promise<void> {
  await store.put(entry);
  notifyQueueChanged();
}

export async function discardQueued(clientRequestId: string, store: PaymentQueueStore = getPaymentQueueStore()): Promise<void> {
  await store.remove(clientRequestId);
  notifyQueueChanged();
}

/** Duplicidade recusada pelo servidor: o operador confirmou, então volta para a fila com `confirmDuplicate`. */
export async function confirmQueuedDuplicate(
  clientRequestId: string,
  store: PaymentQueueStore = getPaymentQueueStore(),
): Promise<void> {
  const entry = (await store.list()).find((item) => item.clientRequestId === clientRequestId);
  if (!entry) return;
  await store.put({
    ...entry,
    state: 'PENDING',
    errorCode: null,
    errorMessage: null,
    payment: { ...entry.payment, confirmDuplicate: true },
  });
  notifyQueueChanged();
}
