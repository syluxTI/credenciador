import {
  scheduleItemSchema,
  scheduleResponseSchema,
  type CreateScheduleItemInput,
  type UpdateScheduleItemRequest,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';

export const scheduleKeys = { all: ['schedule'] as const };

export function useSchedule() {
  return useQuery({
    queryKey: scheduleKeys.all,
    queryFn: ({ signal }) => apiFetch('/schedule', { schema: scheduleResponseSchema, signal }),
    // O item "Agora" muda com o relógio.
    refetchInterval: 60_000,
  });
}

export function useSaveScheduleItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; body: CreateScheduleItemInput | UpdateScheduleItemRequest }) =>
      input.id
        ? apiFetch(`/schedule/${input.id}`, { method: 'PATCH', body: input.body, schema: scheduleItemSchema })
        : apiFetch('/schedule', { method: 'POST', body: input.body, schema: scheduleItemSchema }),
    onSuccess: () => client.invalidateQueries({ queryKey: scheduleKeys.all }),
  });
}

export function useDeleteScheduleItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/schedule/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: scheduleKeys.all }),
  });
}
