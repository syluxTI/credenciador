import { PAYMENT_METHOD_LABELS, type PaymentDuplicateMatch, type PaymentDuplicateReason } from '@credenciador/shared';
import { Button, Modal } from '@/design-system';
import { formatDateTime } from '@/lib/format';
import { formatBRL } from '../money';

const REASONS: Record<PaymentDuplicateReason, string> = {
  TRANSACTION_ID: 'Mesmo ID de transação',
  RECEIPT: 'Mesmo comprovante (arquivo igual)',
  AMOUNT_AND_TIME: 'Mesmo valor e forma há poucos minutos',
};

export interface DuplicateDialogProps {
  open: boolean;
  matches: PaymentDuplicateMatch[];
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Alerta de duplicidade: mostra com o que bateu e só grava se o operador confirmar. */
export function DuplicateDialog({ open, matches, loading, onConfirm, onCancel }: DuplicateDialogProps) {
  return (
    <Modal
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title="Possível pagamento duplicado"
      description="Este pagamento parece igual a outro já registrado. Confira antes de confirmar."
      size="sm"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            Revisar
          </Button>
          <Button variant="primary" onClick={onConfirm} loading={loading}>
            Confirmar mesmo assim
          </Button>
        </div>
      }
    >
      {matches.length === 0 ? (
        <p className="text-body text-fg-muted">Não foi possível listar os pagamentos parecidos.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {matches.map((match) => (
            <li key={match.paymentId} className="rounded-xl bg-surface-muted p-3 text-label">
              <p className="font-semibold text-fg">{REASONS[match.reason]}</p>
              <p className="text-fg-muted">
                Pedido {match.orderNumber} · {formatBRL(match.amountCents)} · {PAYMENT_METHOD_LABELS[match.method]}
              </p>
              <p className="text-fg-muted">
                Registrado por {match.registeredByDisplayName} em {formatDateTime(match.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
