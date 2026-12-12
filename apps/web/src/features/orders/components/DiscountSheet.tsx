import { requestDiscountRequestSchema, formatBRL, applyDiscount } from '@credenciador/shared';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, Sheet, Textarea, notify } from '@/design-system';
import { orderErrorMessage, useRequestDiscount } from '../queries';

/** Pedido de desconto: percentual (em pontos-base) e motivo, enviado à aprovação do líder ou do admin. */
export function DiscountSheet({
  orderId,
  subtotalCents,
  open,
  onOpenChange,
}: {
  orderId: string;
  subtotalCents: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [percent, setPercent] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ percent?: string; reason?: string }>({});
  const request = useRequestDiscount(orderId);

  const bps = Math.round(Number(percent.replace(',', '.')) * 100);
  const preview = Number.isFinite(bps) && bps > 0 && bps <= 10_000 ? applyDiscount(subtotalCents, bps) : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = requestDiscountRequestSchema.safeParse({ percentBps: bps, reason });
    if (!parsed.success) {
      const next: { percent?: string; reason?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'percentBps') next.percent = percent.trim() ? 'Desconto inválido' : 'Informe o desconto';
        else next.reason = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    request.mutate(parsed.data, {
      onSuccess: () => {
        notify.success('Pedido de desconto enviado', 'Você recebe um aviso quando for decidido.');
        setPercent('');
        setReason('');
        onOpenChange(false);
      },
      onError: (error) => notify.error(orderErrorMessage(error, 'Não foi possível pedir o desconto')),
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Pedir desconto"
      description="O preço do cardápio é fixo. Um líder ou o admin precisa aprovar antes de você fechar."
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Desconto (%)" required error={errors.percent} hint={preview !== null ? `De ${formatBRL(subtotalCents)} para ${formatBRL(preview)}` : undefined}>
          <Input inputMode="decimal" value={percent} onChange={(event) => setPercent(event.target.value)} placeholder="Ex.: 5" />
        </Field>
        <Field label="Motivo" required error={errors.reason}>
          <Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} />
        </Field>
        <Button type="submit" variant="primary" size="lg" fullWidth loading={request.isPending}>
          Enviar para aprovação
        </Button>
      </form>
    </Sheet>
  );
}
