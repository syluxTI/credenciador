import type { OrderDetail } from '@credenciador/shared';
import { useRef } from 'react';
import { Button, InlineAlert, notify } from '@/design-system';
import { useAttachRefundReceipt } from '@/features/approvals/queries';
import { useInGroup } from '@/features/auth/roles';
import { isApiError } from '@/lib/api';

/** Caixa/admin anexa o comprovante do estorno de cancelamento aprovado (parcial, total ou troca) de pedido com pagamento. */
export function RefundReceiptAction({ order }: { order: OrderDetail }) {
  const allowed = useInGroup('CASHIER_DESK');
  const attach = useAttachRefundReceipt();
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingRequests = order.cancellationRequests.filter((request) => request.status === 'APPROVED' && !request.refundReceiptUrl).slice(0, 1);
  if (!allowed || order.paidCents <= 0 || pendingRequests.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      {pendingRequests.map((request) => (
        <InlineAlert key={request.id} tone="warning" title="Estorno sem comprovante">
          O cancelamento aprovado precisa do comprovante do estorno devolvido ao cliente.
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            hidden
            aria-label="Arquivo do comprovante do estorno"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              attach.mutate(
                { requestId: request.id, file },
                {
                  onSuccess: () => notify.success('Comprovante do estorno anexado'),
                  onError: (error) => notify.error('Não foi possível anexar', isApiError(error) ? error.message : undefined),
                },
              );
            }}
          />
          <div className="mt-2">
            <Button size="sm" variant="secondary" loading={attach.isPending} onClick={() => fileRef.current?.click()}>
              Anexar comprovante do estorno
            </Button>
          </div>
        </InlineAlert>
      ))}
    </div>
  );
}
