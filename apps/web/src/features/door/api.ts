import {
  checkinCorrectionResponseSchema,
  checkinIncidentSchema,
  checkinSummarySchema,
  customerSearchResponseSchema,
  validateTicketResponseSchema,
  type CheckinCorrectionRequest,
  type CreateCheckinIncidentRequest,
  type ValidateTicketRequest,
  type ValidateTicketResponse,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { loadEntryPoint } from './use-door-paths';

/** Pedido de validação sem o requestId (nasce a cada leitura/confirmação, no fluxo). */
export type ValidateInput =
  | { method: 'QR'; payload: string; confirm?: boolean }
  | { method: 'CODE'; code: string }
  | { method: 'MANUAL'; ticketId: string };

export function validateTicket(
  input: ValidateInput,
  requestId: string,
  signal?: AbortSignal,
): Promise<ValidateTicketResponse> {
  const entryPoint = loadEntryPoint().trim();
  const body: ValidateTicketRequest = { ...input, requestId, ...(entryPoint ? { entryPoint } : {}) };
  return apiFetch('/tickets/validate', {
    method: 'POST',
    body,
    schema: validateTicketResponseSchema,
    signal,
    // 401 não leva ao login: a leitura pendente (e seu requestId) é preservada e a porta pede nova senha na própria tela
    onUnauthorized: 'throw',
  });
}

export function searchCustomers(q: string, signal?: AbortSignal) {
  return apiFetch('/customers/search', { query: { q }, schema: customerSearchResponseSchema, signal });
}

/** Presentes x esperados e últimas leituras; o SSE `checkin:novo` invalida, e há refresh leve de 30 s. */
export function useCheckinSummary() {
  return useQuery({
    queryKey: ['checkin', 'summary'],
    queryFn: () => apiFetch('/checkin/summary', { schema: checkinSummarySchema }),
    refetchInterval: 30_000,
  });
}

/** Pessoa que não está na base ("fora da base"). */
export function useCreateIncident() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateCheckinIncidentRequest) =>
      apiFetch('/checkin/incidents', { method: 'POST', body, schema: checkinIncidentSchema }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['checkin'] }),
  });
}

/** "Corrigir dados" depois do check-in. */
export function useCorrectData() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CheckinCorrectionRequest) =>
      apiFetch('/checkin/corrections', { method: 'POST', body, schema: checkinCorrectionResponseSchema }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['door'] });
      void client.invalidateQueries({ queryKey: ['participants'] });
    },
  });
}
