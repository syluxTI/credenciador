import {
  createAreaParticipantResponseSchema,
  createCustomerResponseSchema,
  type CreateAreaParticipantRequest,
  type CreateCustomerRequest,
} from '@credenciador/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

export function useCreateCustomer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateCustomerRequest) =>
      apiFetch('/customers', { method: 'POST', body, schema: createCustomerResponseSchema }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['door'] });
      void client.invalidateQueries({ queryKey: ['participants'] });
      void client.invalidateQueries({ queryKey: queryKeys.customers.all });
      void client.invalidateQueries({ queryKey: ['checkin'] });
    },
  });
}

export function useCreateAreaParticipant() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateAreaParticipantRequest) =>
      apiFetch('/customers/participants', { method: 'POST', body, schema: createAreaParticipantResponseSchema }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['door'] });
      void client.invalidateQueries({ queryKey: ['participants'] });
      void client.invalidateQueries({ queryKey: queryKeys.customers.all });
    },
  });
}
