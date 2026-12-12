import { useState } from 'react';
import { Button, Field, Input, InlineAlert, Sheet } from '@/design-system';
import { formatWhatsapp } from '@/lib/format';
import { useUpdateParticipantPhone } from '../queries';

/** Corrige o WhatsApp do cliente. O original é preservado e a troca é auditada pelo servidor. */
export function EditPhoneSheet({
  open,
  onOpenChange,
  customerId,
  current,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  current: string | null;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const update = useUpdateParticipantPhone(customerId);
  const digits = value.replace(/\D/g, '');
  const valid = digits.length >= 10 && digits.length <= 13;

  const submit = () => {
    setError(null);
    update.mutate(digits, {
      onSuccess: () => onOpenChange(false),
      onError: () => setError('Não foi possível salvar o número. Confira o DDD e tente de novo.'),
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setValue(current ? formatWhatsapp(current) : '');
          setError(null);
        }
        onOpenChange(next);
      }}
      title="Editar WhatsApp"
      description="O número anterior fica registrado na ficha."
      footer={
        <Button variant="primary" size="xl" fullWidth loading={update.isPending} disabled={!valid} onClick={submit}>
          Salvar número
        </Button>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !update.isPending) submit();
        }}
      >
        <Field label="WhatsApp com DDD" hint="Exemplo: (61) 99812-3344">
          <Input type="tel" inputMode="tel" autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)} />
        </Field>
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      </form>
    </Sheet>
  );
}
