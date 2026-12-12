import { PAYMENT_METHOD_LABELS } from '@credenciador/shared';
import { useState } from 'react';
import { Button, ConfirmDialog, IconWifiOff, InlineAlert } from '@/design-system';
import { formatRelative } from '@/lib/format';
import { formatBRL } from '../money';
import { usePaymentQueue } from '../offline/use-payment-queue';

/**
 * Comprovantes guardados no aparelho. Mostra o que espera conexão, o que o servidor recusou (com o motivo) e
 * deixa confirmar uma duplicidade ou descartar. Some quando a fila está vazia.
 */
export function PendingPayments() {
  const queue = usePaymentQueue();
  const [discarding, setDiscarding] = useState<string | null>(null);
  if (queue.entries.length === 0) return null;
  const pending = queue.entries.filter((entry) => entry.state === 'PENDING');
  const failed = queue.entries.filter((entry) => entry.state === 'FAILED');

  return (
    <section aria-label="Pagamentos guardados no aparelho" className="flex flex-col gap-3">
      {pending.length > 0 ? (
        <InlineAlert
          tone="warning"
          title={pending.length === 1 ? '1 comprovante aguardando envio' : `${pending.length} comprovantes aguardando envio`}
        >
          <div className="flex flex-col gap-2">
            <ul className="flex flex-col gap-1">
              {pending.map((entry) => (
                <li key={entry.clientRequestId} className="text-label">
                  Pedido {entry.orderNumber} · {entry.customerName} · {formatBRL(entry.payment.amountCents)} ·{' '}
                  {PAYMENT_METHOD_LABELS[entry.payment.method]} · guardado {formatRelative(entry.createdAt)}
                </li>
              ))}
            </ul>
            <div>
              <Button size="sm" variant="secondary" loading={queue.flushing} onClick={queue.flush} leftIcon={<IconWifiOff size={16} />}>
                Enviar agora
              </Button>
            </div>
          </div>
        </InlineAlert>
      ) : null}
      {failed.map((entry) => (
        <InlineAlert key={entry.clientRequestId} tone="danger" title={`Pedido ${entry.orderNumber} não foi registrado`}>
          <div className="flex flex-col gap-2">
            <p>{entry.errorMessage ?? 'O servidor recusou este pagamento.'}</p>
            <div className="flex flex-wrap gap-2">
              {entry.errorCode === 'PAYMENT_POSSIBLE_DUPLICATE' ? (
                <Button size="sm" variant="primary" onClick={() => void queue.confirmDuplicate(entry.clientRequestId)}>
                  Confirmar mesmo assim
                </Button>
              ) : null}
              <Button size="sm" variant="secondary" onClick={() => setDiscarding(entry.clientRequestId)}>
                Descartar
              </Button>
            </div>
          </div>
        </InlineAlert>
      ))}
      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(open) => !open && setDiscarding(null)}
        title="Descartar este pagamento?"
        description="O comprovante guardado no aparelho será apagado e o pagamento não será registrado."
        confirmLabel="Descartar"
        tone="danger"
        onConfirm={async () => {
          if (discarding) await queue.discard(discarding);
          setDiscarding(null);
        }}
      />
    </section>
  );
}
