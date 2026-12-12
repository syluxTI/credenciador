import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useSession } from '@/features/auth/session';
import { notify } from '@/design-system';
import { useOnline } from '@/lib/use-online';
import { confirmQueuedDuplicate, discardQueued, flushQueue, isFlushing, subscribeQueue } from './queue';
import { getPaymentQueueStore, type QueuedPayment } from './queue-store';

const RETRY_INTERVAL_MS = 30_000;

export interface PaymentQueue {
  entries: QueuedPayment[];
  flushing: boolean;
  flush: () => void;
  discard: (clientRequestId: string) => Promise<void>;
  confirmDuplicate: (clientRequestId: string) => Promise<void>;
}

/**
 * Fila de comprovantes guardados no aparelho da pessoa logada. Reenvia ao abrir a tela, quando a conexão volta e a
 * cada 30 s enquanto houver pendência. O reenvio automático (`autoFlush`) fica só no layout autenticado, para
 * funcionar em qualquer tela sem duplicar. Cada reenvio usa o mesmo clientRequestId (sem duplicar pagamento).
 */
export function usePaymentQueue({ autoFlush = false }: { autoFlush?: boolean } = {}): PaymentQueue {
  const { user } = useSession();
  const userId = user?.id ?? null;
  const online = useOnline();
  const client = useQueryClient();
  const [all, setAll] = useState<QueuedPayment[]>([]);
  const flushing = useSyncExternalStore(subscribeQueue, isFlushing, () => false);

  const flush = useCallback(() => {
    if (!userId) return;
    void flushQueue(userId)
      .then((result) => {
        if (result.sent.length > 0) {
          void client.invalidateQueries({
            predicate: (q) => ['orders', 'payments', 'my-sales', 'goal', 'ranking'].includes(String(q.queryKey[0])),
          });
          notify.success(
            result.sent.length === 1 ? 'Comprovante enviado' : `${result.sent.length} comprovantes enviados`,
            'Os pagamentos guardados no aparelho foram registrados.',
          );
        }
        if (result.failed > 0) {
          notify.error('Um pagamento guardado foi recusado', 'Abra a fila do caixa para ver o motivo.');
        }
      })
      .catch(() => undefined);
  }, [client, userId]);

  useEffect(() => {
    let active = true;
    const load = () => {
      getPaymentQueueStore()
        .list()
        .then((list) => {
          if (active) setAll(list);
        })
        .catch(() => undefined /* IndexedDB indisponível: a fila fica vazia */);
    };
    load();
    const unsubscribe = subscribeQueue(load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const hasPending = all.some((entry) => entry.userId === userId && entry.state === 'PENDING');

  useEffect(() => {
    if (!autoFlush || !online || !hasPending) return;
    flush();
    const timer = setInterval(flush, RETRY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [autoFlush, online, hasPending, flush]);

  return {
    entries: all.filter((entry) => entry.userId === userId),
    flushing,
    flush,
    discard: (id) => discardQueued(id),
    confirmDuplicate: async (id) => {
      await confirmQueuedDuplicate(id);
      flush();
    },
  };
}
