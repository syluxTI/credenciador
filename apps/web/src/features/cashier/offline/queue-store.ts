import type { RegisterPaymentInput } from '@credenciador/shared';

/** Dados do pagamento guardados no aparelho (sem o arquivo nem o identificador, que ficam à parte). */
export type QueuedPaymentFields = Omit<RegisterPaymentInput, 'receiptFileId' | 'clientRequestId'>;

export interface QueuedPayment {
  /** Idempotência: o MESMO identificador vai em todo reenvio. */
  clientRequestId: string;
  /** Quem registrou: só essa pessoa reenvia (a API grava "registrado por" a partir da sessão). */
  userId: string;
  orderId: string;
  orderNumber: number;
  customerName: string;
  payment: QueuedPaymentFields;
  file: Blob;
  fileName: string;
  createdAt: string;
  attempts: number;
  /** PENDING = aguardando rede; FAILED = o servidor recusou e é preciso decidir (ver `errorCode`). */
  state: 'PENDING' | 'FAILED';
  errorCode: string | null;
  errorMessage: string | null;
}

/** Armazenamento da fila offline (IndexedDB em produção; memória nos testes). */
export interface PaymentQueueStore {
  list(): Promise<QueuedPayment[]>;
  put(entry: QueuedPayment): Promise<void>;
  remove(clientRequestId: string): Promise<void>;
}

const DB_NAME = 'horsepass-cashier';
const STORE = 'payments';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'clientRequestId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB indisponível'));
  });
}

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = action(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error('Falha no IndexedDB'));
        };
      }),
  );
}

export const indexedDbStore: PaymentQueueStore = {
  async list() {
    const all = await run('readonly', (store) => store.getAll() as IDBRequest<QueuedPayment[]>);
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  async put(entry) {
    await run('readwrite', (store) => store.put(entry));
  },
  async remove(clientRequestId) {
    await run('readwrite', (store) => store.delete(clientRequestId));
  },
};

/** Armazenamento em memória (testes e navegadores sem IndexedDB). */
export function createMemoryStore(initial: QueuedPayment[] = []): PaymentQueueStore {
  const map = new Map(initial.map((entry) => [entry.clientRequestId, entry]));
  return {
    list: () => Promise.resolve([...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
    put: (entry) => {
      map.set(entry.clientRequestId, entry);
      return Promise.resolve();
    },
    remove: (id) => {
      map.delete(id);
      return Promise.resolve();
    },
  };
}

let current: PaymentQueueStore | null = null;

export function getPaymentQueueStore(): PaymentQueueStore {
  current ??= typeof indexedDB === 'undefined' ? createMemoryStore() : indexedDbStore;
  return current;
}

/** Troca o armazenamento (testes). */
export function setPaymentQueueStore(store: PaymentQueueStore | null): void {
  current = store;
}
