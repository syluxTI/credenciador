import type { ValidatedTicket } from '@credenciador/shared';
import { Button, InlineAlert, Sheet } from '@/design-system';

export interface ConfirmationSheetProps {
  open: boolean;
  ticket: ValidatedTicket | null;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** QR externo localizado: o operador confere o documento do titular e confirma o credenciamento. */
export function ConfirmationSheet({ open, ticket, loading, onConfirm, onCancel }: ConfirmationSheetProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && !loading) onCancel();
      }}
      title="Conferir titular"
      description="Este QR Code é de outra plataforma. Confira o documento do titular antes de credenciar."
      footer={
        <div className="grid gap-2">
          <Button variant="primary" size="xl" fullWidth loading={loading} onClick={onConfirm}>
            CONFIRMAR CREDENCIAMENTO
          </Button>
          <Button variant="ghost" size="lg" fullWidth disabled={loading} onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      }
    >
      {ticket ? (
        <div className="grid gap-3" data-testid="confirm-holder">
          <p className="text-h2 break-words">{ticket.holderName}</p>
          <p className="font-mono text-title tabular-nums">{ticket.documentMasked}</p>
          {ticket.category ? <p className="text-body-lg text-fg-muted">{ticket.category}</p> : null}
          <InlineAlert tone="info">Peça um documento com foto e compare com o CPF/CNPJ mostrado.</InlineAlert>
        </div>
      ) : null}
    </Sheet>
  );
}
