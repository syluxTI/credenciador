import {
  registerPaymentResponseSchema,
  storedFileMetaSchema,
  type RegisterPaymentResponse,
} from '@credenciador/shared';
import { apiFetch, apiUpload } from '@/lib/api';
import type { QueuedPayment } from './queue-store';

/**
 * Envia o comprovante (POST /files, idempotente por sha256) e registra o pagamento com o identificador da
 * requisição. Reenviar com o MESMO `clientRequestId` nunca duplica o pagamento (a API responde `replayed`).
 */
export async function sendPayment(entry: QueuedPayment, signal?: AbortSignal): Promise<RegisterPaymentResponse> {
  const form = new FormData();
  form.append('purpose', 'PAYMENT_RECEIPT');
  form.append('file', new File([entry.file], entry.fileName, { type: entry.file.type }));
  const file = await apiUpload('/files', form, { schema: storedFileMetaSchema, signal });
  return apiFetch(`/orders/${entry.orderId}/payments`, {
    method: 'POST',
    body: { ...entry.payment, receiptFileId: file.id, clientRequestId: entry.clientRequestId },
    schema: registerPaymentResponseSchema,
    signal,
  });
}
