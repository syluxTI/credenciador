import {
  pushConfigSchema,
  pushSubscriptionRequestSchema,
  type PushSubscriptionRequest,
} from '@credenciador/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from '@/features/auth/session';
import { apiFetch } from '@/lib/api';

export type PushStatus =
  /** Consultando o servidor e o aparelho. */
  | 'loading'
  /** Navegador sem Push (no iPhone, só com o app na tela de início, iOS 16.4+). */
  | 'unsupported'
  /** Servidor sem chaves VAPID ou service worker ainda não registrado: não dá para ligar agora. */
  | 'unavailable'
  /** Permissão negada no navegador: só se reativa nos ajustes do aparelho. */
  | 'blocked'
  | 'off'
  | 'on';

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** Chave VAPID (base64url) → bytes para `applicationServerKey`. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob((base64Url + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await navigator.serviceWorker.getRegistration()) ?? null;
  } catch {
    return null;
  }
}

/** Corpo da inscrição no formato do contrato (validado antes de enviar). */
export function subscriptionBody(subscription: PushSubscription): PushSubscriptionRequest {
  const json = subscription.toJSON();
  return pushSubscriptionRequestSchema.parse({ endpoint: json.endpoint, keys: json.keys });
}

function sendSubscription(subscription: PushSubscription): Promise<unknown> {
  return apiFetch('/push/subscriptions', { method: 'POST', body: subscriptionBody(subscription) });
}

export interface UsePushSubscription {
  status: PushStatus;
  busy: boolean;
  error: string | null;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
}

/**
 * Inscrição de Web Push deste aparelho (docs/mirante/README.md §1, contracts/push.ts). `enable` pede a permissão,
 * inscreve no PushManager com a chave VAPID do servidor e registra em POST /push/subscriptions; `disable` faz o
 * caminho inverso. O service worker (public/push-sw.js) mostra a notificação com a coruja.
 */
export function usePushSubscription(): UsePushSubscription {
  const { user } = useSession();
  const supported = pushSupported();
  const config = useQuery({
    queryKey: ['push', 'config'],
    queryFn: () => apiFetch('/push/config', { schema: pushConfigSchema }),
    enabled: supported && user !== null,
    staleTime: 10 * 60_000,
  });
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [hasWorker, setHasWorker] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    supported ? Notification.permission : 'default',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supported) return;
    let alive = true;
    void (async () => {
      const reg = await registration();
      const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
      if (!alive) return;
      setHasWorker(reg !== null);
      setSubscribed(sub !== null);
    })();
    return () => {
      alive = false;
    };
  }, [supported]);

  const enable = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const publicKey = config.data?.publicKey;
      const reg = await registration();
      if (!config.data?.enabled || !publicKey || !reg) {
        setError('Os avisos no celular não estão disponíveis agora.');
        return;
      }
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') return;
      const existing = await reg.pushManager.getSubscription();
      const subscription =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));
      await sendSubscription(subscription);
      setSubscribed(true);
    } catch {
      setError('Não foi possível ligar os avisos neste aparelho. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }, [config.data]);

  const disable = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const reg = await registration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await apiFetch<void>('/push/subscriptions/remove', { method: 'POST', body: { endpoint } });
      }
      setSubscribed(false);
    } catch {
      setError('Não foi possível desligar os avisos. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }, []);

  let status: PushStatus;
  if (!supported) status = 'unsupported';
  else if (config.isPending || subscribed === null) status = 'loading';
  else if (permission === 'denied') status = 'blocked';
  else if (subscribed && permission === 'granted') status = 'on';
  else if (!config.data?.enabled || !hasWorker) status = 'unavailable';
  else status = 'off';

  return { status, busy, error, enable, disable };
}

/**
 * Reassocia a inscrição existente deste aparelho à pessoa logada (o servidor atualiza o dono do mesmo endpoint).
 * Cobre aparelho compartilhado: quem entra depois passa a receber os próprios avisos, não os do anterior.
 */
export function usePushOwnerSync(): void {
  const { user } = useSession();
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId || !pushSupported() || Notification.permission !== 'granted') return;
    let alive = true;
    void (async () => {
      const reg = await registration();
      const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
      if (!alive || !sub) return;
      try {
        await sendSubscription(sub);
      } catch {
        /* servidor sem Push ou rede fora: tenta de novo na próxima sessão */
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId]);
}
