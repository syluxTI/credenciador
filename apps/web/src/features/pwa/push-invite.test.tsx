import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushInvite } from './PushInvite';
import { resetPushInviteForTests } from './push-invite-storage';

const hook = vi.hoisted(() => ({ supported: true, status: 'off', enable: vi.fn(() => Promise.resolve()) }));
vi.mock('./use-push-subscription', () => ({
  pushSupported: () => hook.supported,
  usePushSubscription: () => ({ status: hook.status, busy: false, error: null, enable: hook.enable, disable: vi.fn() }),
}));

const KEY = 'credenciador:push-invite-until';

function setPermission(value: NotificationPermission) {
  vi.stubGlobal('Notification', { permission: value });
}
async function wait(ms = 4100) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  resetPushInviteForTests();
  hook.supported = true;
  hook.status = 'off';
  hook.enable.mockClear();
  setPermission('default');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Convite de notificações', () => {
  it('aparece com push suportado e permissão "default"', async () => {
    render(<PushInvite />);
    await wait();
    expect(screen.getByRole('dialog')).toHaveTextContent('Ativar notificações');
  });

  it.each(['denied', 'granted'] as const)('não aparece com permissão %s', async (perm) => {
    setPermission(perm);
    render(<PushInvite />);
    await wait();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('não aparece sem suporte a push (iPhone fora do app instalado)', async () => {
    hook.supported = false;
    hook.status = 'unsupported';
    render(<PushInvite />);
    await wait();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('"Agora não" fecha e respeita o intervalo de 24 h', async () => {
    const { unmount } = render(<PushInvite />);
    await wait();
    await userEvent.click(screen.getByRole('button', { name: 'Agora não' }));
    await wait(1000);
    expect(screen.queryByRole('dialog')?.getAttribute('data-state') ?? 'closed').toBe('closed');
    expect(Number(localStorage.getItem(KEY))).toBeGreaterThan(Date.now() + 23 * 3600_000);
    unmount();
    resetPushInviteForTests();
    render(<PushInvite />);
    await wait();
    expect(screen.queryByRole('dialog')?.getAttribute('data-state') ?? 'closed').toBe('closed');
    localStorage.setItem(KEY, String(Date.now() - 1));
    resetPushInviteForTests();
    const second = render(<PushInvite />);
    await wait();
    expect(second.getByRole('dialog')).toBeInTheDocument();
  });

  it('o botão ativa chamando o enable', async () => {
    render(<PushInvite />);
    await wait();
    await userEvent.click(screen.getAllByRole('button', { name: 'Ativar notificações' })[0]!);
    expect(hook.enable).toHaveBeenCalledTimes(1);
  });
});
