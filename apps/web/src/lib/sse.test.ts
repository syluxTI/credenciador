import { describe, expect, it, vi } from 'vitest';
import { SseClient } from './sse';

/** EventSource falso: controla abertura, erro e mensagens. */
class FakeSource {
  static instances: FakeSource[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
  constructor(readonly url: string) {
    FakeSource.instances.push(this);
  }
  addEventListener(name: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail(fatal: boolean) {
    this.readyState = fatal ? 2 : 0;
    this.onerror?.();
  }
  emit(name: string, data: unknown) {
    for (const l of this.listeners.get(name) ?? []) l({ data: typeof data === 'string' ? data : JSON.stringify(data) } as MessageEvent<string>);
  }
}

function make(options: ConstructorParameters<typeof SseClient>[0] = {}) {
  FakeSource.instances = [];
  const client = new SseClient({ createSource: (url) => new FakeSource(url) as unknown as EventSource, ...options });
  return { client, src: () => FakeSource.instances.at(-1)! };
}

const goal = { paidCents: 100, updatedAt: '2026-11-20T10:00:00.000Z' };

describe('SseClient', () => {
  it('conecta em /api/v1/stream e entrega payloads válidos aos assinantes', () => {
    const { client, src } = make();
    const handler = vi.fn();
    client.subscribe('meta:atualizada', handler);
    client.start();
    expect(src().url).toBe('/api/v1/stream');
    src().open();
    src().emit('meta:atualizada', goal);
    expect(handler).toHaveBeenCalledWith(goal);
  });

  it('ignora JSON quebrado e payload fora do contrato', () => {
    const { client, src } = make();
    const handler = vi.fn();
    client.subscribe('meta:atualizada', handler);
    client.start();
    src().emit('meta:atualizada', '{nao-json');
    src().emit('meta:atualizada', { paidCents: 'muito' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('cancela a assinatura', () => {
    const { client, src } = make();
    const handler = vi.fn();
    const off = client.subscribe('meta:atualizada', handler);
    client.start();
    off();
    src().emit('meta:atualizada', goal);
    expect(handler).not.toHaveBeenCalled();
  });

  it('avisa onReconnect só a partir da reconexão (não na primeira abertura)', () => {
    const onReconnect = vi.fn();
    const { client, src } = make({ onReconnect });
    client.start();
    src().open();
    expect(onReconnect).not.toHaveBeenCalled();
    // queda de rede: o navegador reconecta sozinho (readyState volta a CONNECTING)
    src().fail(false);
    src().open();
    expect(onReconnect).toHaveBeenCalledTimes(1);
    // abrir de novo sem queda não repete
    src().open();
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it('quando o navegador desiste (fatal), avisa onClosed e tenta de novo com espera', () => {
    vi.useFakeTimers();
    try {
      const onClosed = vi.fn();
      const onReconnect = vi.fn();
      const { client, src } = make({ onClosed, onReconnect, backoff: () => 1000 });
      client.start();
      src().open();
      src().fail(true);
      expect(onClosed).toHaveBeenCalledTimes(1);
      expect(FakeSource.instances).toHaveLength(1);
      vi.advanceTimersByTime(1000);
      expect(FakeSource.instances).toHaveLength(2);
      src().open();
      expect(onReconnect).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stop fecha a conexão e cancela a nova tentativa', () => {
    vi.useFakeTimers();
    try {
      const { client, src } = make({ backoff: () => 500 });
      client.start();
      const first = src();
      first.fail(true);
      client.stop();
      expect(first.closed).toBe(true);
      vi.advanceTimersByTime(5000);
      expect(FakeSource.instances).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('nudge reabre uma conexão fechada', () => {
    const { client, src } = make({ backoff: () => 60_000 });
    client.start();
    src().fail(true);
    client.nudge();
    expect(FakeSource.instances).toHaveLength(2);
  });
});
