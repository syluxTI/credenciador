import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router';
import { notify } from '@/design-system';
import { clearSession, useSession } from '@/features/auth/session';
import { PrintStationAgent } from '@/features/door/label/print-station';
import { AnnouncementPopups } from '@/features/notices/AnnouncementPopups';
import { PushInvite } from '@/features/pwa/PushInvite';
import { InstallInvite } from '@/features/pwa/InstallInvite';
import { usePushOwnerSync } from '@/features/pwa/use-push-subscription';
import { UNAUTHORIZED_EVENT } from '@/lib/api';
import { SseProvider } from '@/lib/SseProvider';
import { useSseEvent } from '@/lib/use-sse';
import { LOGIN_PATH } from './paths';

/** `sessao:encerrada` (bloqueio, desativação ou sessão revogada): limpa tudo e volta ao login. */
function SessionEndedListener() {
  const client = useQueryClient();
  const navigate = useNavigate();
  useSseEvent('sessao:encerrada', (payload) => {
    clearSession(client);
    notify.error(
      payload.reason === 'REVOKED' ? 'Sua sessão foi encerrada' : 'Seu acesso foi encerrado',
      'Entre de novo ou fale com a organização do evento.',
    );
    void navigate(LOGIN_PATH, { replace: true });
  });
  return null;
}

/** Raiz de todas as rotas: 401 global, conexão em tempo real (SSE) e convite de instalação. */
export function RootLayout() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSession();
  usePushOwnerSync();

  useEffect(() => {
    const onUnauthorized = () => {
      clearSession(client);
      if (location.pathname === LOGIN_PATH) return;
      const next = encodeURIComponent(location.pathname + location.search);
      void navigate(`${LOGIN_PATH}?next=${next}`, { replace: true });
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [client, navigate, location.pathname, location.search]);

  // A conexão em tempo real só existe com sessão ativa (e é fechada no logout).
  return (
    <SseProvider enabled={user !== null}>
      <SessionEndedListener />
      <PrintStationAgent />
      <Outlet />
      <ScrollRestoration />
      <InstallInvite />
      {user ? <PushInvite /> : null}
      <AnnouncementPopups />
    </SseProvider>
  );
}
