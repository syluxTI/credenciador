import {
  paymentListResponseSchema,
  paymentSchema,
  type ListPaymentsInput,
  type ReconcilePaymentRequest,
  type ReportPeriod,
} from '@credenciador/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_PREFIX, apiFetch, ApiError, type QueryParams } from '@/lib/api';

export function usePayments(params: ListPaymentsInput) {
  return useQuery({
    queryKey: ['payments', 'list', params],
    queryFn: ({ signal }) =>
      apiFetch('/payments', { query: params as QueryParams, schema: paymentListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });
}

/** Conferência do admin: REGISTERED → CHECKED ou DIVERGENT (com observação). */
export function useReconcilePayment() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: ReconcilePaymentRequest & { id: string }) =>
      apiFetch(`/payments/${id}/reconcile`, { method: 'POST', body, schema: paymentSchema }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['payments'] });
    },
  });
}

/** Baixa o CSV de notas fiscais (80% produto, 20% ISS) e devolve o arquivo para salvar. */
export async function downloadInvoicesCsv(period: ReportPeriod): Promise<{ blob: Blob; filename: string }> {
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}/reports/export/invoices?period=${period}`, { credentials: 'same-origin' });
  } catch {
    throw new ApiError({ status: 0, code: 'NETWORK_ERROR', message: 'Não foi possível conectar ao servidor.' });
  }
  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      code: 'UNKNOWN_ERROR',
      message: 'Não foi possível gerar o arquivo de notas fiscais.',
    });
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const named = /filename="?([^";]+)"?/i.exec(disposition)?.[1];
  return { blob: await response.blob(), filename: named ?? `notas-fiscais-${period.toLowerCase()}.csv` };
}

/** Entrega o arquivo ao navegador. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
