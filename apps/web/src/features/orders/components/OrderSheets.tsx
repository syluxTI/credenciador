import {
  CANCELLATION_KINDS,
  CANCELLATION_KIND_LABELS,
  parseBRLToCents,
  requestCancellationRequestSchema,
  type CancellationKind,
} from '@credenciador/shared';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, Select, Sheet, Textarea, notify } from '@/design-system';
import { orderErrorMessage, useChangeSeller, useRequestCancellation, useSellerChoices } from '../queries';

/** Pedido de cancelamento (total, parcial ou troca): sempre vai para aprovação. */
export function CancellationSheet({
  orderId,
  open,
  onOpenChange,
  direct = false,
}: {
  orderId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** ADMIN ou LEADER que gere o pedido: cancela na hora, sem aprovação. */
  direct?: boolean;
}) {
  const [kind, setKind] = useState<CancellationKind>('TOTAL');
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState('');
  const [errors, setErrors] = useState<{ reason?: string; refund?: string }>({});
  const request = useRequestCancellation(orderId);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const refundCents = refund.trim() ? parseBRLToCents(refund) : null;
    const parsed = requestCancellationRequestSchema.safeParse({ kind, reason, refundCents });
    if (!parsed.success) {
      const next: { reason?: string; refund?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'refundCents') next.refund = issue.message;
        else next.reason = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    request.mutate(parsed.data, {
      onSuccess: (created) => {
        if (created.status === 'APPROVED') notify.success('Pedido cancelado', 'Cancelamento registrado sem precisar de aprovação.');
        else notify.success('Pedido de cancelamento enviado', 'Um líder ou o admin precisa aprovar.');
        onOpenChange(false);
      },
      onError: (error) => notify.error(orderErrorMessage(error, 'Não foi possível pedir o cancelamento')),
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={direct ? 'Cancelar pedido' : 'Pedir cancelamento'}
      description={
        direct
          ? 'Vale na hora, sem aprovação. Nada é apagado: o cancelamento fica registrado com o motivo.'
          : 'Nada é apagado: o pedido só muda depois da aprovação.'
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Tipo">
          <Select
            value={kind}
            onValueChange={(value) => setKind(value as CancellationKind)}
            options={CANCELLATION_KINDS.map((value) => ({ value, label: CANCELLATION_KIND_LABELS[value] }))}
          />
        </Field>
        {kind === 'PARTIAL' ? (
          <Field label="Valor a estornar (R$)" required error={errors.refund}>
            <Input inputMode="decimal" value={refund} onChange={(event) => setRefund(event.target.value)} />
          </Field>
        ) : null}
        <Field label="Motivo" required error={errors.reason}>
          <Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} />
        </Field>
        <Button type="submit" variant="danger" size="lg" fullWidth loading={request.isPending}>
          {direct ? 'Cancelar pedido' : 'Enviar para aprovação'}
        </Button>
      </form>
    </Sheet>
  );
}

const NO_TAG = 'none';

/** Troca de tag (só ADMIN): motivo obrigatório; "Sem tag" vira venda sem credenciamento. */
export function ChangeSellerSheet({ orderId, currentSellerId, open, onOpenChange }: { orderId: string; currentSellerId: string | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const choices = useSellerChoices(open);
  const [sellerId, setSellerId] = useState<string>(currentSellerId ?? NO_TAG);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const change = useChangeSeller(orderId);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reason.trim().length < 3) {
      setError('Informe o motivo');
      return;
    }
    setError(undefined);
    change.mutate(
      { sellerId: sellerId === NO_TAG ? null : sellerId, reason: reason.trim() },
      {
        onSuccess: () => {
          notify.success('Tag trocada');
          onOpenChange(false);
        },
        onError: (caught) => notify.error(orderErrorMessage(caught, 'Não foi possível trocar a tag')),
      },
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Trocar tag" description="Afeta o ranking, não a meta. Fica registrado na auditoria.">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Vendedor da tag">
          <Select
            value={sellerId}
            onValueChange={setSellerId}
            options={[
              { value: NO_TAG, label: 'Sem tag (venda sem credenciamento)' },
              ...(choices.data?.items ?? []).map((user) => ({ value: user.id, label: user.displayName })),
            ]}
          />
        </Field>
        <Field label="Motivo" required error={error}>
          <Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} />
        </Field>
        <Button type="submit" variant="primary" size="lg" fullWidth loading={change.isPending}>
          Trocar tag
        </Button>
      </form>
    </Sheet>
  );
}
