import { PAYMENT_METHOD_LABELS, type Payment } from '@credenciador/shared';
import { Badge } from '@/design-system';
import { formatBRL } from '@/features/cashier/money';
import { formatDateTime } from '@/lib/format';
import { externalLinkProps } from '@/lib/open-external';

/** Pagamentos do pedido com o comprovante visível: o aprovador confere antes de decidir. */
export function PaymentReceipts({ payments, orderNumber }: { payments: readonly Payment[]; orderNumber: number }) {
  if (payments.length === 0) return null;
  return (
    <ul className="flex flex-col gap-3" aria-label={`Pagamentos do pedido ${orderNumber}`}>
      {payments.map((payment) => {
        const isImage = payment.receiptMimeType.startsWith('image/');
        const rejected = payment.rejectedAt !== null;
        return (
          <li key={payment.id} className="flex gap-3 rounded-xl border border-line p-3">
            <div className="shrink-0">
              {isImage ? (
                <a href={payment.receiptUrl} {...externalLinkProps()} aria-label="Ampliar comprovante">
                  <img
                    src={payment.receiptUrl}
                    alt={`Comprovante do pagamento de ${formatBRL(payment.amountCents)}`}
                    className="size-20 rounded-lg border border-line bg-surface-muted object-cover"
                  />
                </a>
              ) : (
                <a
                  className="grid size-20 place-items-center rounded-lg border border-line bg-surface-muted text-label font-semibold text-act underline"
                  href={payment.receiptUrl}
                  {...externalLinkProps()}
                >
                  Abrir PDF
                </a>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-1.5 text-body font-semibold text-fg">
                {formatBRL(payment.amountCents)} · {PAYMENT_METHOD_LABELS[payment.method]}
                {payment.method === 'CREDIT' && payment.installments > 1 ? ` ${payment.installments}x` : ''}
                {rejected ? <Badge tone="danger">Recusado</Badge> : null}
              </span>
              {payment.transactionId ? <span className="text-caption text-fg-muted">ID {payment.transactionId}</span> : null}
              {payment.payerName ? (
                <span className="text-caption text-fg-muted">
                  Pagador {payment.payerName}
                  {payment.payerDocumentMasked ? ` · ${payment.payerDocumentMasked}` : ''}
                </span>
              ) : null}
              <span className="text-caption text-fg-muted">
                Registrado por {payment.registeredBy.displayName} · {formatDateTime(payment.createdAt)}
              </span>
              <a className="text-label font-semibold text-act underline" href={payment.receiptUrl} {...externalLinkProps()}>
                Abrir comprovante
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
