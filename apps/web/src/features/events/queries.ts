import { eventSchema, publicConfigSchema } from '@credenciador/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { useSession } from '@/features/auth/session';

/** Configuração pública (nome do app, evento, versão dos termos). Disponível antes do login. */
export function usePublicConfig() {
  return useQuery({
    queryKey: queryKeys.publicConfig(),
    queryFn: () => apiFetch('/public/config', { schema: publicConfigSchema, skipUnauthorizedEvent: true }),
    staleTime: 10 * 60_000,
  });
}

/** Evento atual (autenticado). */
export function useCurrentEvent() {
  const { user } = useSession();
  return useQuery({
    queryKey: queryKeys.events.current(),
    queryFn: () => apiFetch('/events/current', { schema: eventSchema }),
    enabled: user !== null,
    staleTime: 5 * 60_000,
  });
}
