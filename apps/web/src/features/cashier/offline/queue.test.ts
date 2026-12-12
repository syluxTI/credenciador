import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { confirmQueuedDuplicate, discardQueued, enqueuePayment, flushQueue } from './queue';
import { createMemoryStore, type QueuedPayment } from './queue-store';

const OK = {
  payment: {},
  order: { id: 'o', number: 1, status: 'PAYMENT_REVIEW', totalCents: 1, paidCents: 1, sentToReview: true, downPayment: false },
  replayed: false,
} as never;

function entry(id: string, overrides: Partial<QueuedPayment> = {}): QueuedPayment {
  return {
    clientRequestId: id,
    userId: 'user-1',
    orderId: 'order-1',
    orderNumber: 10,
    customerName: 'Cliente Teste',
    payment: { method: 'PIX', amountCents: 5000, installments: 1 },
    file: new Blob(['x'], { type: 'image/jpeg' }),
    fileName: 'comprovante.jpg',
    createdAt: `2026-12-05T10:00:0${id.slice(-1)}.000Z`,
    attempts: 0,
    state: 'PENDING',
    errorCode: null,
    errorMessage: null,
    ...overrides,
  };
}

const network = () => new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'sem rede' });

describe('fila offline de pagamentos', () => {
  it('reenvia com o MESMO clientRequestId depois de falha de rede e remove ao concluir', async () => {
    const store = createMemoryStore();
    await enqueuePayment(entry('req-1'), store);
    const seen: string[] = [];
    const send = vi
      .fn()
      .mockImplementationOnce((e: QueuedPayment) => {
        seen.push(e.clientRequestId);
        return Promise.reject(network());
      })
      .mockImplementationOnce((e: QueuedPayment) => {
        seen.push(e.clientRequestId);
        return Promise.resolve(OK);
      });

    const first = await flushQueue('user-1', { store, send });
    expect(first.interrupted).toBe(true);
    expect((await store.list())[0]).toMatchObject({ clientRequestId: 'req-1', attempts: 1, state: 'PENDING' });

    const second = await flushQueue('user-1', { store, send });
    expect(second.sent).toHaveLength(1);
    expect(await store.list()).toHaveLength(0);
    expect(seen).toEqual(['req-1', 'req-1']);
  });

  it('para na primeira falha de rede e mantém a ordem', async () => {
    const store = createMemoryStore([entry('req-1'), entry('req-2')]);
    const send = vi.fn().mockRejectedValue(network());
    await flushQueue('user-1', { store, send });
    expect(send).toHaveBeenCalledTimes(1);
    expect(await store.list()).toHaveLength(2);
  });

  it('recusa do servidor vira FAILED com o motivo e segue para o próximo', async () => {
    const store = createMemoryStore([entry('req-1'), entry('req-2')]);
    const send = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ status: 422, code: 'RECEIPT_INVALID', message: 'Comprovante inválido' }))
      .mockResolvedValueOnce(OK);
    const result = await flushQueue('user-1', { store, send });
    expect(result).toMatchObject({ failed: 1, interrupted: false });
    const left = await store.list();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ clientRequestId: 'req-1', state: 'FAILED', errorCode: 'RECEIPT_INVALID' });
    // FAILED não é reenviado sozinho
    send.mockClear();
    await flushQueue('user-1', { store, send });
    expect(send).not.toHaveBeenCalled();
  });

  it('só reenvia o que é da pessoa logada', async () => {
    const store = createMemoryStore([entry('req-1', { userId: 'outra-pessoa' })]);
    const send = vi.fn().mockResolvedValue(OK);
    await flushQueue('user-1', { store, send });
    expect(send).not.toHaveBeenCalled();
    expect(await store.list()).toHaveLength(1);
  });

  it('duplicidade confirmada volta para a fila com confirmDuplicate e o mesmo identificador', async () => {
    const store = createMemoryStore([
      entry('req-1', { state: 'FAILED', errorCode: 'PAYMENT_POSSIBLE_DUPLICATE', errorMessage: 'duplicado' }),
    ]);
    await confirmQueuedDuplicate('req-1', store);
    const sent: QueuedPayment[] = [];
    await flushQueue('user-1', {
      store,
      send: (e) => {
        sent.push(e);
        return Promise.resolve(OK);
      },
    });
    expect(sent[0]?.clientRequestId).toBe('req-1');
    expect(sent[0]?.payment.confirmDuplicate).toBe(true);
  });

  it('descartar apaga a entrada', async () => {
    const store = createMemoryStore([entry('req-1')]);
    await discardQueued('req-1', store);
    expect(await store.list()).toHaveLength(0);
  });
});
