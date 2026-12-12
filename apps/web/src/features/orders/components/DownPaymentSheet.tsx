import { balancePlanInputSchema, formatBRL, type OrderDetail } from '@credenciador/shared';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, Sheet, notify } from '@/design-system';
import { orderErrorMessage, useConfirmDownPayment } from '../queries';

/** "Confirmar como entrada": o que já foi pago é a entrada e o restante será parcelado fora do caixa. */
export function DownPaymentSheet({
  order,
  open,
  onOpenChange,
}: {
  order: OrderDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [installments, setInstallments] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ installments?: string; note?: string }>({});
  const confirm = useConfirmDownPayment(order.id);
  const total = order.totalCents - order.refundedCents;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = balancePlanInputSchema.safeParse({
      balanceInstallments: installments.trim() === '' ? undefined : Number(installments),
      ...(note.trim() ? { balanceNote: note.trim() } : {}),
    });
    if (!parsed.success) {
      const next: { installments?: string; note?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'balanceNote') next.note = issue.message;
        else next.installments = 'Informe de 1 a 60 parcelas';
      }
      setErrors(next);
      return;
    }
    setErrors({});
    confirm.mutate(parsed.data, {
      onSuccess: () => {
        notify.success('Entrada confirmada', `Pedido ${order.number}`);
        onOpenChange(false);
      },
      onError: (caught) => notify.error(orderErrorMessage(caught, 'Não foi possível confirmar a entrada')),
    });
  };

  const count = Number(installments);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Confirmar como entrada"
      description="O restante será pago em parcelas, fora do caixa do evento."
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-body text-fg-muted">
          Pago <b className="text-fg">{formatBRL(order.paidCents)}</b> de {formatBRL(total)} · saldo{' '}
          <b className="text-fg">{formatBRL(order.balanceCents)}</b>
        </p>
        <Field label="Parcelas do saldo" required error={errors.installments}>
          <Input type="number" inputMode="numeric" min={1} max={60} value={installments} onChange={(event) => setInstallments(event.target.value)} />
        </Field>
        <Field label="Como será pago o saldo" error={errors.note} hint="Opcional. Ex.: boleto mensal a partir de 10/12.">
          <Input value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {Number.isInteger(count) && count >= 1 && count <= 60 ? (
          <p className="text-body text-fg-muted">
            Saldo de {formatBRL(order.balanceCents)} em {count} {count === 1 ? 'parcela' : 'parcelas'}
          </p>
        ) : null}
        <Button type="submit" variant="primary" size="lg" fullWidth loading={confirm.isPending}>
          Confirmar entrada
        </Button>
      </form>
    </Sheet>
  );
}
