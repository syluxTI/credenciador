import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { queryKeys } from './query-keys';
import { SseClient } from './sse';
import { SseProvider } from './SseProvider';
import { invalidateAllExceptSession, SSE_INVALIDATIONS } from './sse-invalidation';
import { useSseEvent } from './use-sse';

class FakeSource {
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
  addEventListener(name: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  close() {
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  emit(name: string, data: unknown) {
    for (const l of this.listeners.get(name) ?? []) l({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
}

const sale = {
  orderId: '11111111-1111-4111-8111-111111111111',
  number: 7,
  sellerId: null,
  sellerDisplayName: null,
  sellerPhotoUrl: null,
  productLabel: 'Produto Teste',
  totalCents: 1000,
  paidAt: '2026-11-20T10:00:00.000Z',
  text: 'Nova venda de Produto Teste no caixa',
};

function setup(onSale?: (text: string) => void) {
  const source = new FakeSource();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const sse = new SseClient({
    createSource: () => source as unknown as EventSource,
    onReconnect: () => invalidateAllExceptSession(queryClient),
  });
  queryClient.setQueryData(['orders', 'list'], [1]);
  queryClient.setQueryData(['users', 'list'], [1]);
  queryClient.setQueryData(['goal'], [1]);
  queryClient.setQueryData(queryKeys.session(), { user: 'x' });

  function Listener() {
    useSseEvent('venda:paga', (payload) => onSale?.(payload.text));
    return null;
  }
  const view = render(
    <QueryClientProvider client={queryClient}>
      <SseProvider client={sse}>
        <Listener />
      </SseProvider>
    </QueryClientProvider>,
  );
  const stale = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated === true;
  return { source, queryClient, view, stale };
}

describe('SseProvider e useSseEvent', () => {
  it('evento invalida só os domínios mapeados e entrega o payload ao assinante', () => {
    const onSale = vi.fn();
    const { source, stale } = setup(onSale);
    act(() => source.open());
    act(() => source.emit('venda:paga', sale));
    expect(onSale).toHaveBeenCalledWith('Nova venda de Produto Teste no caixa');
    expect(SSE_INVALIDATIONS['venda:paga']).toContain('orders');
    expect(stale(['orders', 'list'])).toBe(true);
    expect(stale(['goal'])).toBe(true);
    expect(stale(['users', 'list'])).toBe(false);
    expect(stale(queryKeys.session())).toBe(false);
  });

  it('evento:resetado invalida tudo, menos a sessão', () => {
    const { source, stale } = setup();
    act(() => source.open());
    act(() => source.emit('evento:resetado', { at: new Date().toISOString() }));
    expect(stale(['orders', 'list'])).toBe(true);
    expect(stale(['users', 'list'])).toBe(true);
    expect(stale(queryKeys.session())).toBe(false);
  });

  it('ao reconectar invalida tudo, menos a sessão', () => {
    const { source, stale } = setup();
    act(() => source.open());
    act(() => {
      source.readyState = 0;
      source.onerror?.();
      source.open();
    });
    expect(stale(['orders', 'list'])).toBe(true);
    expect(stale(['users', 'list'])).toBe(true);
    expect(stale(queryKeys.session())).toBe(false);
  });

  it('desmontar fecha a conexão', () => {
    const { source, view } = setup();
    act(() => source.open());
    view.unmount();
    expect(source.readyState).toBe(2);
  });
});
