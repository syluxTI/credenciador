import {
  contractDataDocumentsSchema,
  contractDataSchema,
  contractListResponseSchema,
  type ListContractsInput,
} from '@credenciador/shared';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { apiFetch, isApiError, type QueryParams } from '@/lib/api';

/** Raiz 'contracts': o SSE de pedidos não a invalida; a lista recarrega ao reabrir a tela. */
export function useContracts(params: ListContractsInput) {
  return useQuery({
    queryKey: ['contracts', 'list', params],
    queryFn: ({ signal }) =>
      apiFetch('/contracts', { query: params as QueryParams, schema: contractListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });
}

/** Dados do contrato de um pedido (documentos mascarados). 404 = formulário ainda não enviado. */
export function useContractData(orderId: string, enabled = true) {
  return useQuery({
    queryKey: ['orders', 'contract-data', orderId],
    queryFn: ({ signal }) =>
      apiFetch(`/orders/${orderId}/contract-data`, { schema: contractDataSchema, signal }),
    enabled: enabled && Boolean(orderId),
    retry: (count, error) => !(isApiError(error) && error.status === 404) && count < 2,
  });
}

/** Documentos completos (ADMIN, auditado). Nada é guardado em cache: o resultado fica só no componente. */
export function useRevealContractDocuments(orderId: string) {
  return useMutation({
    mutationFn: () =>
      apiFetch(`/orders/${orderId}/contract-data/reveal`, { method: 'POST', schema: contractDataDocumentsSchema }),
  });
}
