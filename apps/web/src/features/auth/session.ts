import {
  sessionResponseSchema,
  type LoginRequest,
  type Role,
  type SessionResponse,
  type SessionUser,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { apiFetch, isApiError, setCsrfToken } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { releasePrintStation } from '@/features/door/label/station-id';

/** Sessão atual, ou `null` quando não há sessão (401 de GET /auth/session não é erro). */
export const sessionQueryOptions = {
  queryKey: queryKeys.session(),
  queryFn: async (): Promise<SessionResponse | null> => {
    try {
      const session = await apiFetch('/auth/session', {
        schema: sessionResponseSchema,
        skipUnauthorizedEvent: true,
      });
      setCsrfToken(session.csrfToken);
      return session;
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setCsrfToken(null);
        return null;
      }
      throw error;
    }
  },
  // Sem rede a consulta falha na hora (em vez de ficar pausada para sempre): o app abre com o ingresso salvo.
  networkMode: 'always',
  staleTime: 5 * 60_000,
  retry: false,
  refetchOnWindowFocus: true,
} as const;

/**
 * "Sair" explícito: o guarda leva a /entrar SEM ?next= (sem isso, sair pelo Perfil gravava next=/perfil e o
 * próximo login, até de outra pessoa, voltava para lá em vez do início do perfil, como o painel do admin).
 */
let signedOut = false;
export function wasSignedOut(): boolean {
  return signedOut;
}

/** Guarda a sessão no cache e o CSRF em memória. */
export function setSession(client: QueryClient, session: SessionResponse | null): void {
  if (session) signedOut = false;
  setCsrfToken(session?.csrfToken ?? null);
  client.setQueryData(queryKeys.session(), session);
}

/** Limpa TUDO (dados de outra pessoa nunca ficam em cache) e deixa a sessão vazia. */
export function clearSession(client: QueryClient): void {
  // A ordem importa: primeiro a sessão vira nula — os componentes inscritos (guardas de rota, layouts)
  // são notificados e redirecionam para /entrar. Só depois os demais dados do usuário saem do cache.
  // (client.clear() antes disso removia a própria consulta de sessão e deixava os guardas "presos"
  // na sessão antiga: o "Sair" não tirava o usuário da área logada.)
  setSession(client, null);
  void client.cancelQueries({ predicate: (query) => !isSessionQuery(query.queryKey) });
  client.removeQueries({ predicate: (query) => !isSessionQuery(query.queryKey) });
  client.getMutationCache().clear();
}

function isSessionQuery(queryKey: readonly unknown[]): boolean {
  const sessionKey = queryKeys.session();
  return queryKey.length === sessionKey.length && queryKey.every((part, index) => part === sessionKey[index]);
}

export interface UseSessionResult {
  session: SessionResponse | null;
  user: SessionUser | null;
  /** Perfis da pessoa (vazio sem sessão). Uma pessoa tem vários. */
  roles: readonly Role[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

const NO_ROLES: readonly Role[] = [];

export function useSession(): UseSessionResult {
  const query = useQuery(sessionQueryOptions);
  const session = query.data ?? null;
  return {
    session,
    user: session?.user ?? null,
    roles: session?.user.roles ?? NO_ROLES,
    isLoading: query.isPending,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}

/** Aviso de sessão expirando: menos de 60 minutos para o limite absoluto (docs/04 §8.6). */
export const SESSION_EXPIRY_WARNING_MINUTES = 60;

/** Minutos inteiros até `expiresAt` (0 quando já expirou). */
export function minutesUntilExpiry(expiresAt: string | Date, now: Date = new Date()): number {
  const end = typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt;
  return Math.max(0, Math.floor((end.getTime() - now.getTime()) / 60_000));
}

export interface SessionExpiryState {
  /** Minutos até a sessão expirar de vez; `null` sem sessão. */
  minutesLeft: number | null;
  /** true quando restam menos de `thresholdMinutes` (padrão 60). */
  expiring: boolean;
}

/** Acompanha o prazo da sessão (reavalia a cada 30 s) para telas que precisam avisar antes de expirar. */
export function useSessionExpiry(thresholdMinutes: number = SESSION_EXPIRY_WARNING_MINUTES): SessionExpiryState {
  const { session } = useSession();
  const expiresAt = session?.expiresAt ?? null;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  if (!expiresAt) return { minutesLeft: null, expiring: false };
  const minutesLeft = minutesUntilExpiry(expiresAt, now);
  return { minutesLeft, expiring: minutesLeft < thresholdMinutes };
}

export function useLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginRequest) =>
      apiFetch('/auth/login', {
        method: 'POST',
        body,
        schema: sessionResponseSchema,
        skipUnauthorizedEvent: true,
      }),
    onSuccess: (session) => {
      // Troca de pessoa no mesmo aparelho: descarta qualquer cache anterior antes de guardar a nova sessão.
      client.clear();
      setSession(client, session);
    },
  });
}

/** Desliga o Web Push deste aparelho antes de sair: aparelho compartilhado não pode receber avisos de quem saiu. */
async function dropPushSubscription(): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (!sub) return;
    const endpoint = sub.endpoint;
    await apiFetch<void>('/push/subscriptions/remove', { method: 'POST', body: { endpoint }, skipUnauthorizedEvent: true });
    await sub.unsubscribe();
  } catch {
    /* melhor esforço: o logout segue mesmo assim */
  }
}

export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      // Computador de impressão: sai da lista enquanto a sessão ainda vale (depois do logout o DELETE seria recusado).
      await releasePrintStation();
      await dropPushSubscription();
      await apiFetch<void>('/auth/logout', { method: 'POST', skipUnauthorizedEvent: true });
    },
    // Mesmo se o servidor falhar/estiver offline, a sessão local é encerrada.
    onSettled: () => {
      signedOut = true;
      clearSession(client);
    },
  });
}
