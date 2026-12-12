import {
  PAYMENT_CONDITION_LABELS,
  formatBRL,
  orderTotalCents,
  parseBRLToCents,
  updateOrderPricesRequestSchema,
  type OrderDetail,
} from '@credenciador/shared';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, Sheet, Textarea, notify } from '@/design-system';
import { orderErrorMessage, useUpdateOrderPrices } from '../queries';

function toReais(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function PricesSheet({
  order,
  open,
  onOpenChange,
}: {
  order: OrderDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(order.items.map((item) => [item.id, toReais(item.unitPriceCents)])),
  );
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const update = useUpdateOrderPrices(order.id);

  const parsedItems = order.items.map((item) => ({
    id: item.id,
    unitPriceCents: parseBRLToCents(values[item.id] ?? ''),
  }));
  const allValid = parsedItems.every((item) => item.unitPriceCents !== null && item.unitPriceCents > 0);
  const subtotal = parsedItems.reduce((sum, item) => sum + (item.unitPriceCents ?? 0), 0);
  const preview = allValid
    ? orderTotalCents(subtotal, order.discountBps, order.includesPartner, order.includesSecondSeat)
    : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    for (const item of parsedItems) {
      if (item.unitPriceCents === null || item.unitPriceCents <= 0) next[item.id] = 'Informe um valor válido';
    }
    const parsed = updateOrderPricesRequestSchema.safeParse({ items: parsedItems, reason });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'reason') next['reason'] = issue.message;
      }
    }
    if (Object.keys(next).length > 0 || !parsed.success) {
      setErrors(next);
      return;
    }
    setErrors({});
    update.mutate(parsed.data, {
      onSuccess: () => {
        notify.success('Valores atualizados');
        onOpenChange(false);
      },
      onError: (caught) => notify.error(orderErrorMessage(caught, 'Não foi possível alterar os valores')),
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Alterar valores negociados"
      description="Só o admin. Fica registrado na auditoria com o motivo."
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {order.items.map((item) => (
          <Field
            key={item.id}
            label={`${item.product.name} ${PAYMENT_CONDITION_LABELS[item.condition].toLowerCase()} (R$)`}
            required
            error={errors[item.id]}
          >
            <Input
              inputMode="decimal"
              value={values[item.id] ?? ''}
              onChange={(event) => setValues((current) => ({ ...current, [item.id]: event.target.value }))}
            />
          </Field>
        ))}
        {preview !== null ? (
          <p className="text-body text-fg-muted">
            Novo total: <b className="text-fg">{formatBRL(preview)}</b>
            {order.includesPartner ? ' (com sócio)' : ''}
            {order.includesSecondSeat ? ' (com segunda cadeira)' : ''}
          </p>
        ) : null}
        <Field label="Motivo" required error={errors['reason']}>
          <Textarea
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
          />
        </Field>
        <Button type="submit" variant="primary" size="lg" fullWidth loading={update.isPending}>
          Salvar valores
        </Button>
      </form>
    </Sheet>
  );
}
