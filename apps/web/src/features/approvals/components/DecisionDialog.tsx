import { useState } from 'react';
import { Button, Field, InlineAlert, Modal, Textarea } from '@/design-system';

export interface DecisionDialogProps {
  open: boolean;
  approve: boolean;
  summary: string;
  /** Aviso extra antes de aprovar (ex.: cancelamento tira o pedido da meta). */
  warning?: string | undefined;
  loading: boolean;
  error: string | null;
  onSubmit: (note: string) => void;
  onClose: () => void;
}

const MIN_REFUSAL_NOTE = 3;

/** Confirma a decisão. Recusar exige motivo; aprovar aceita uma observação opcional. */
export function DecisionDialog({ open, approve, summary, warning, loading, error, onSubmit, onClose }: DecisionDialogProps) {
  const [note, setNote] = useState('');
  const trimmed = note.trim();
  const missing = !approve && trimmed.length < MIN_REFUSAL_NOTE;
  const [touched, setTouched] = useState(false);

  const close = () => {
    setNote('');
    setTouched(false);
    onClose();
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !next && !loading && close()}
      title={approve ? 'Aprovar pedido' : 'Recusar pedido'}
      description={summary}
      size="sm"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={close} disabled={loading}>
            Voltar
          </Button>
          <Button
            variant={approve ? 'primary' : 'danger'}
            loading={loading}
            onClick={() => {
              setTouched(true);
              if (!missing) onSubmit(trimmed);
            }}
          >
            {approve ? 'Aprovar' : 'Recusar'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {approve && warning ? <InlineAlert tone="warning">{warning}</InlineAlert> : null}
        <Field
          label={approve ? 'Observação (opcional)' : 'Motivo da recusa'}
          required={!approve}
          error={touched && missing ? 'Explique o motivo para o vendedor' : undefined}
        >
          <Textarea rows={3} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      </div>
    </Modal>
  );
}
