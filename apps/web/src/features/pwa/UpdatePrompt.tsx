import { RefreshCw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/design-system';
import { OUTDATED_CLIENT_EVENT } from '@/lib/api';
import { isCriticalOperationActive, useCriticalOperationActive } from '@/lib/critical-operation';

/** Publicações frequentes: o aparelho procura versão nova a cada 2 minutos e ao voltar para o app. */
const CHECK_INTERVAL_MS = 2 * 60 * 1000;

/** O suficiente do roteador para saber quando a pessoa troca de tela. */
export interface NavigationSource {
  subscribe: (listener: (state: { location: { pathname: string } }) => void) => () => void;
}

/**
 * Versão nova do app: aplica SOZINHA no próximo momento seguro (troca de tela ou volta para o app), nunca durante
 * uma operação crítica (validação em andamento). O aviso continua para quem quiser atualizar na hora. Versão antiga
 * no aparelho quebra a leitura das respostas da API (ex.: pagamento registrado aparecendo como falha).
 */
export function UpdatePrompt({ navigation }: { navigation?: NavigationSource }) {
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      registrationRef.current = registration;
      setInterval(() => void registration.update(), CHECK_INTERVAL_MS);
    },
  });
  const busy = useCriticalOperationActive();

  // Procura versão nova ao voltar para o app e quando a API responde num formato que esta versão não conhece.
  useEffect(() => {
    const check = () => void registrationRef.current?.update().catch(() => undefined);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(OUTDATED_CLIENT_EVENT, check);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(OUTDATED_CLIENT_EVENT, check);
    };
  }, []);

  // Com versão nova pronta: aplica na próxima troca de tela ou na volta para o app (nada em andamento se perde).
  useEffect(() => {
    if (!needRefresh) return;
    const apply = () => {
      if (!isCriticalOperationActive()) void updateServiceWorker(true);
    };
    let lastPath = window.location.pathname;
    const unsubscribe = navigation?.subscribe((state) => {
      if (state.location.pathname === lastPath) return;
      lastPath = state.location.pathname;
      apply();
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') apply();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe?.();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [needRefresh, navigation, updateServiceWorker]);

  if (!needRefresh) return null;
  return (
    <div
      role="status"
      className="glass-float fixed inset-x-4 top-[max(0.75rem,var(--safe-top))] z-(--z-toast) mx-auto flex max-w-md items-center gap-3 rounded-2xl p-3"
    >
      <div className="min-w-0 flex-1">
        <p className="text-label text-fg">Nova versão disponível</p>
        <p className="text-caption text-fg-muted">
          {busy ? 'Conclua a validação em andamento para atualizar.' : 'Atualize para usar as melhorias.'}
        </p>
      </div>
      <Button
        variant="primary"
        size="sm"
        leftIcon={<RefreshCw />}
        disabled={busy}
        onClick={() => {
          if (isCriticalOperationActive()) return;
          void updateServiceWorker(true);
        }}
      >
        Atualizar
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setNeedRefresh(false)}>
        Depois
      </Button>
    </div>
  );
}
