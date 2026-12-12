import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type State = 'running' | 'suspended' | 'interrupted';

/** AudioContext falso: estado controlável e resume() que o torna "running". */
function installFakeAudio(initial: State) {
  const ctx = {
    state: initial,
    currentTime: 0,
    destination: {},
    resume: vi.fn(() => {
      ctx.state = 'running';
      return Promise.resolve();
    }),
    createOscillator: vi.fn(() => ({ type: '', frequency: { value: 0 }, connect: (n: unknown) => n, start: vi.fn(), stop: vi.fn() })),
    createGain: vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: (n: unknown) => n,
    })),
  };
  Object.defineProperty(window, 'AudioContext', { configurable: true, value: function FakeCtx() { return ctx; } });
  return ctx;
}

beforeEach(() => vi.resetModules());
afterEach(() => Reflect.deleteProperty(window, 'AudioContext'));

describe('som do leitor', () => {
  it('playResultSound retoma um contexto suspenso/interrompido antes de tocar', async () => {
    const ctx = installFakeAudio('interrupted');
    const { playResultSound } = await import('./sound');
    playResultSound('valid');
    await vi.waitFor(() => expect(ctx.createOscillator).toHaveBeenCalled());
    expect(ctx.resume).toHaveBeenCalled();
  });

  it('installAudioUnlock é permanente: cada gesto e a volta do segundo plano retomam o áudio', async () => {
    const ctx = installFakeAudio('suspended');
    const { installAudioUnlock } = await import('./sound');
    const dispose = installAudioUnlock();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    for (let n = 2; n <= 3; n += 1) {
      ctx.state = 'interrupted'; // voltou do segundo plano / ligação
      window.dispatchEvent(new Event('pointerdown'));
      expect(ctx.resume).toHaveBeenCalledTimes(n);
    }
    ctx.state = 'suspended';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ctx.resume).toHaveBeenCalledTimes(4);
    dispose();
    ctx.state = 'suspended';
    window.dispatchEvent(new Event('pointerdown'));
    expect(ctx.resume).toHaveBeenCalledTimes(4);
  });
});
