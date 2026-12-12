import { externalLinkProps } from '@/lib/open-external';
import { PAYMENT_METHOD_LABELS, RECONCILIATION_STATUS_LABELS, type PaymentListItem } from '@credenciador/shared';
import { useState } from 'react';
import { Button, Field, InlineAlert, KeyValue, notify, Sheet, Textarea } from '@/design-system';
import { isApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { formatBRL } from '@/features/cashier/money';
import { useReconcilePayment } from '../queries';

export interface PaymentSheetProps {
  payment: PaymentListItem | null;
  onClose: () => void;
}

function Body({ payment, onClose }: { payment: PaymentListItem; onClose: () => void }) {
  const reconcile = useReconcilePayment();
  const [note, setNote] = useState(payment.reconciliationNote ?? '');
  const [divergent, setDivergent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noteMissing = note.trim().length < 3;
  const isImage = payment.receiptMimeType.startsWith('image/');

  const send = (status: 'CHECKED' | 'DIVERGENT') => {
    setError(null);
    if (status === 'DIVERGENT' && noteMissing) {
      setError('Explique a divergência.');
      return;
    }
    reconcile.mutate(
      { id: payment.id, status, ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          notify.success(status === 'CHECKED' ? 'Pagamento conferido' : 'Divergência registrada');
          onClose();
        },
        onError: (cause) => setError(isApiError(cause) ? cause.message : 'Não foi possível salvar.'),
      },
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <KeyValue
        columns={2}
        items={[
          { label: 'Pedido', value: `${payment.order.number} · ${payment.order.customerName}` },
          { label: 'Valor', value: formatBRL(payment.amountCents) },
          {
            label: 'Forma',
            value:
              PAYMENT_METHOD_LABELS[payment.method] +
              (payment.method === 'CREDIT' && payment.installments > 1 ? ` em ${payment.installments}x` : ''),
          },
          { label: 'Adquirente', value: payment.acquirer ?? '-' },
          { label: 'ID da transação', value: payment.transactionId ?? '-' },
          {
            label: 'Pagador',
            value: payment.payerName
              ? `${payment.payerName}${payment.payerDocumentMasked ? ` · ${payment.payerDocumentMasked}` : ''}`
              : (payment.payerDocumentMasked ?? '-'),
          },
          { label: 'Registrado por', value: `${payment.registeredBy.displayName} · ${formatDateTime(payment.createdAt)}` },
          { label: 'Vendedor (tag)', value: payment.order.sellerDisplayName ?? 'Sem tag' },
          { label: 'Situação', value: RECONCILIATION_STATUS_LABELS[payment.reconciliation] },
          {
            label: 'Conferido por',
            value: payment.reconciledBy ? `${payment.reconciledBy.displayName} · ${formatDateTime(payment.reconciledAt)}` : '-',
          },
        ]}
      />
      {payment.rejectedAt ? (
        <InlineAlert tone="danger">
          Pagamento recusado na aprovação em {formatDateTime(payment.rejectedAt)}. Não abate o saldo do pedido.
        </InlineAlert>
      ) : null}
      {payment.duplicateConfirmed ? (
        <InlineAlert tone="warning">O caixa confirmou que este pagamento parecia duplicado. Confira com atenção.</InlineAlert>
      ) : null}
      <div className="flex flex-col gap-2">
        <p className="text-overline uppercase text-fg-subtle">Comprovante</p>
        {isImage ? (
          <a href={payment.receiptUrl} {...externalLinkProps()}>
            <img
              src={payment.receiptUrl}
              alt={`Comprovante do pedido ${payment.order.number}`}
              className="max-h-96 w-full rounded-xl border border-line bg-surface-muted object-contain"
            />
          </a>
        ) : null}
        <a className="text-label font-semibold text-act underline" href={payment.receiptUrl} {...externalLinkProps()}>
          Abrir comprovante
        </a>
      </div>
      <Field
        label="Observação da conferência"
        hint={divergent ? 'Obrigatória para registrar divergência.' : 'Opcional ao marcar como conferido.'}
      >
        <Textarea rows={3} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      <div className="grid grid-cols-2 gap-2.5">
        <Button
          variant="danger"
          loading={reconcile.isPending && divergent}
          disabled={reconcile.isPending && !divergent}
          onClick={() => {
            setDivergent(true);
            send('DIVERGENT');
          }}
        >
          Divergente
        </Button>
        <Button
          variant="primary"
          loading={reconcile.isPending && !divergent}
          disabled={reconcile.isPending && divergent}
          onClick={() => {
            setDivergent(false);
            send('CHECKED');
          }}
        >
          Conferido
        </Button>
      </div>
    </div>
  );
}

/** Detalhe do pagamento com comprovante e conferência (só ADMIN chega aqui). */
export function PaymentSheet({ payment, onClose }: PaymentSheetProps) {
  return (
    <Sheet
      open={payment !== null}
      onOpenChange={(open) => !open && onClose()}
      title={payment ? `Pagamento do pedido ${payment.order.number}` : 'Pagamento'}
    >
      {payment ? <Body key={payment.id} payment={payment} onClose={onClose} /> : null}
    </Sheet>
  );
}
