import { whatsappConnectionSchema, type SaveWhatsappConnectionRequest } from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export const WHATSAPP_CONNECTION_KEY = ['whatsapp', 'connection'] as const;

/** Estado da conexão uazapi (consulta ao vivo no servidor: pode levar até 10 s). */
export function useWhatsappConnection(enabled: boolean) {
  return useQuery({
    queryKey: WHATSAPP_CONNECTION_KEY,
    queryFn: ({ signal }) => apiFetch('/whatsapp/connection', { schema: whatsappConnectionSchema, signal }),
    enabled,
    staleTime: 0,
  });
}

export function useSaveWhatsappConnection() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveWhatsappConnectionRequest) =>
      apiFetch('/whatsapp/connection', { method: 'PUT', body, schema: whatsappConnectionSchema }),
    onSuccess: (data) => {
      client.setQueryData(WHATSAPP_CONNECTION_KEY, data);
      void client.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}

export function useRemoveWhatsappConnection() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch('/whatsapp/connection', { method: 'DELETE', schema: whatsappConnectionSchema }),
    onSuccess: (data) => {
      client.setQueryData(WHATSAPP_CONNECTION_KEY, data);
      void client.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}
