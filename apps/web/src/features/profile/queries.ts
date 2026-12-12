import {
  profileSchema,
  type Profile,
  revokeOtherSessionsResponseSchema,
  sessionListResponseSchema,
  sessionResponseSchema,
  type ChangePasswordRequest,
  type UpdatePreferencesRequest,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { setSession } from '@/features/auth/session';
import { apiFetch, apiUpload } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export function useProfile() {
  return useQuery({
    queryKey: queryKeys.profile.me(),
    queryFn: () => apiFetch('/profile', { schema: profileSchema }),
  });
}

/** Preferências de aviso (venda paga e marco da meta): PATCH /profile/preferences. */
export function useUpdatePreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdatePreferencesRequest) =>
      apiFetch('/profile/preferences', { method: 'PATCH', body, schema: profileSchema }),
    onSuccess: (profile) => client.setQueryData(queryKeys.profile.me(), profile),
  });
}

function refreshAfterPhoto(client: ReturnType<typeof useQueryClient>, profile: Profile) {
  client.setQueryData(queryKeys.profile.me(), profile);
  // A foto também está na sessão (cabeçalhos, ranking, telão).
  void client.invalidateQueries({ queryKey: queryKeys.session() });
}

/** Envia a foto de perfil (já reduzida no aparelho): PUT /profile/photo, multipart. */
export function useUploadPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return apiUpload('/profile/photo', form, { method: 'PUT', schema: profileSchema });
    },
    onSuccess: (profile) => refreshAfterPhoto(client, profile),
  });
}

export function useRemovePhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch('/profile/photo', { method: 'DELETE', schema: profileSchema }),
    onSuccess: (profile) => refreshAfterPhoto(client, profile),
  });
}

/** Troca de senha: a API rotaciona a sessão; guardamos a nova (e o novo CSRF) no cache. */
export function useChangePassword() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ChangePasswordRequest) =>
      apiFetch('/profile/change-password', { method: 'POST', body, schema: sessionResponseSchema }),
    onSuccess: (session) => {
      setSession(client, session);
      void client.invalidateQueries({ queryKey: queryKeys.profile.all });
    },
  });
}

export function useSessions() {
  return useQuery({
    queryKey: queryKeys.profile.sessions(),
    queryFn: () => apiFetch('/profile/sessions', { schema: sessionListResponseSchema }),
  });
}

export function useRevokeSession() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/profile/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.profile.sessions() }),
  });
}

export function useRevokeOtherSessions() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch('/profile/sessions/revoke-others', { method: 'POST', schema: revokeOtherSessionsResponseSchema }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.profile.sessions() }),
  });
}
