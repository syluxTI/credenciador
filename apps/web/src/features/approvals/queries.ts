import {
  approvalListResponseSchema,
  cancellationRequestSchema,
  discountRequestSchema,
  paymentApprovalSchema,
  storedFileMetaSchema,
  type ApprovalItem,
  type DecideApprovalRequest,
  type DecidePaymentApprovalRequest,
  type ListApprovalsQuery,
} from '@credenciador/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, apiUpload } from '@/lib/api';

export function useApprovals(query: Pick<ListApprovalsQuery, 'status'>) {
  return useQuery({
    queryKey: ['approvals', 'list', query],
    queryFn: ({ signal }) =>
      apiFetch('/approvals', { query, schema: approvalListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });
}

/** Contagem de pendências (cartão do Início e badge do menu). */
export function usePendingApprovalsCount(enabled = true) {
  return useQuery({
    queryKey: ['approvals', 'pending-count'],
    queryFn: async ({ signal }) =>
      (await apiFetch('/approvals', { query: { status: 'PENDING' }, schema: approvalListResponseSchema, signal }))
        .pendingCount,
    enabled,
  });
}

export interface DecideVars {
  item: ApprovalItem;
  decision: DecideApprovalRequest;
}

/** Domínios afetados por uma decisão de pagamento (a venda entra ou sai da meta, do ranking e do vendido). */
const DECISION_DOMAINS = ['approvals', 'orders', 'goal', 'ranking', 'my-sales', 'payments', 'reports', 'notices'];

/** Aprova ou recusa (desconto ou cancelamento). */
export function useDecideApproval() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ item, decision }: DecideVars): Promise<unknown> =>
      item.kind === 'DISCOUNT'
        ? apiFetch(`/approvals/discounts/${item.request.id}/decision`, {
            method: 'POST',
            body: decision,
            schema: discountRequestSchema,
          })
        : item.kind === 'PAYMENT'
          ? apiFetch(`/approvals/payments/${item.request.id}/decision`, {
              method: 'POST',
              body: decision,
              schema: paymentApprovalSchema,
            })
          : apiFetch(`/approvals/cancellations/${item.request.id}/decision`, {
            method: 'POST',
            body: decision,
            schema: cancellationRequestSchema,
          }),
    onSettled: () => {
      void client.invalidateQueries({ predicate: (q) => DECISION_DOMAINS.includes(String(q.queryKey[0])) });
    },
  });
}

/** Aprova ou recusa a aprovação de pagamento (também usada na tela do pedido). */
export function useDecidePaymentApproval() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ approvalId, decision }: { approvalId: string; decision: DecidePaymentApprovalRequest }) =>
      apiFetch(`/approvals/payments/${approvalId}/decision`, {
        method: 'POST',
        body: decision,
        schema: paymentApprovalSchema,
      }),
    onSettled: () => {
      void client.invalidateQueries({ predicate: (q) => DECISION_DOMAINS.includes(String(q.queryKey[0])) });
    },
  });
}

/** Anexa o comprovante do estorno (CASHIER ou ADMIN) a um cancelamento parcial aprovado. */
export function useAttachRefundReceipt() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ requestId, file }: { requestId: string; file: File }) => {
      const form = new FormData();
      form.append('purpose', 'REFUND_RECEIPT');
      form.append('file', file);
      const stored = await apiUpload('/files', form, { schema: storedFileMetaSchema });
      return apiFetch(`/cancellation-requests/${requestId}/refund-receipt`, {
        method: 'POST',
        body: { fileId: stored.id },
        schema: cancellationRequestSchema,
      });
    },
    onSettled: () => {
      void client.invalidateQueries({ predicate: (q) => ['approvals', 'orders'].includes(String(q.queryKey[0])) });
    },
  });
}
