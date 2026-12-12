import type { SseEventName } from '@credenciador/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, type ReactNode } from 'react';
import { invalidateAllExceptSession, invalidateDomains, SSE_INVALIDATIONS } from './sse-invalidation';
import { SseClient } from './sse';
import { SseContext } from './use-sse';

/**
 * Conexão SSE única do app (monte uma vez, só com sessão ativa). Invalida as consultas dos domínios afetados a cada
 * evento e TUDO ao reconectar. `sessao:encerrada` não é tratado aqui: use `useSseEvent` no layout raiz.
 */
export function SseProvider({
  children,
  client: injected,
  enabled = true,
}: {
  children: ReactNode;
  client?: SseClient;
  /** false (sem sessão): não conecta. */
  enabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const client = useMemo(
    () =>
      injected ??
      new SseClient({
        onReconnect: () => invalidateAllExceptSession(queryClient),
      }),
    [injected, queryClient],
  );

  useEffect(() => {
    const unsubscribes = (Object.keys(SSE_INVALIDATIONS) as SseEventName[]).map((name) =>
      client.subscribe(name, () => invalidateDomains(queryClient, SSE_INVALIDATIONS[name])),
    );
    if (enabled) client.start();
    const nudge = () => {
      if (document.visibilityState === 'visible') client.nudge();
    };
    document.addEventListener('visibilitychange', nudge);
    window.addEventListener('online', nudge);
    return () => {
      document.removeEventListener('visibilitychange', nudge);
      window.removeEventListener('online', nudge);
      unsubscribes.forEach((off) => off());
      client.stop();
    };
  }, [client, queryClient, enabled]);

  return <SseContext.Provider value={client}>{children}</SseContext.Provider>;
}
