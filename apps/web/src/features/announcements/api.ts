import {
  announcementListResponseSchema,
  announcementSchema,
  audienceCountSchema,
  eventSchema,
  type CreateAnnouncementInput,
  type Role,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

export const announcementKeys = {
  all: ['announcements'] as const,
  list: () => ['announcements', 'list'] as const,
  audience: (roles: readonly Role[]) => ['announcements', 'audience', [...roles].sort().join(',')] as const,
};

export function useAnnouncements() {
  return useQuery({
    queryKey: announcementKeys.list(),
    queryFn: ({ signal }) => apiFetch('/announcements', { schema: announcementListResponseSchema, signal }),
    // Leituras e envios agendados mudam sem ação da pessoa.
    refetchInterval: 30_000,
  });
}

export function useAudienceCount(roles: readonly Role[]) {
  return useQuery({
    queryKey: announcementKeys.audience(roles),
    queryFn: ({ signal }) =>
      apiFetch('/announcements/audience-count', { query: { roles: roles.join(',') }, schema: audienceCountSchema, signal }),
  });
}

/** Fuso do evento (para interpretar o horário do agendamento). */
export function useEventTimezone(): string {
  const query = useQuery({
    queryKey: ['events', 'current'],
    queryFn: ({ signal }) => apiFetch('/events/current', { schema: eventSchema, signal }),
    staleTime: 5 * 60_000,
  });
  return query.data?.timezone ?? 'America/Sao_Paulo';
}

export function useCreateAnnouncement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAnnouncementInput) =>
      apiFetch('/announcements', { method: 'POST', body, schema: announcementSchema }),
    onSuccess: () => client.invalidateQueries({ queryKey: announcementKeys.all }),
  });
}

export function useCancelAnnouncement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/announcements/${id}/cancel`, { method: 'POST', schema: announcementSchema }),
    onSuccess: () => client.invalidateQueries({ queryKey: announcementKeys.all }),
  });
}
