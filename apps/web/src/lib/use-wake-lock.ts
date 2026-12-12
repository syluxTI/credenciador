import { useEffect } from 'react';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}
type WakeLockNavigator = Navigator & {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
};

/**
 * Mantém a tela ligada enquanto o componente está montado (cartão do cliente e leitor da porta). O sistema solta o bloqueio ao esconder a aba,
 * então ele é pedido de novo quando a página volta a ficar visível. Sem suporte, não faz nada.
 */
export function useWakeLock(): void {
  useEffect(() => {
    let active = true;
    let sentinel: WakeLockSentinelLike | null = null;

    const acquire = async () => {
      const wakeLock = (navigator as WakeLockNavigator).wakeLock;
      if (!active || !wakeLock || document.visibilityState !== 'visible') return;
      try {
        const obtained = await wakeLock.request('screen');
        // a tela pode ter sido desmontada enquanto o pedido estava pendente: solta na hora
        if (!active) void obtained.release().catch(() => undefined);
        else sentinel = obtained;
      } catch {
        // bateria fraca, economia de energia ou recusa do sistema: segue sem o recurso
      }
    };
    const onVisibility = () => void acquire();

    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      void sentinel?.release().catch(() => undefined);
    };
  }, []);
}
