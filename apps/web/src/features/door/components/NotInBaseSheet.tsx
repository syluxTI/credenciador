import { useState, type FormEvent } from 'react';
import { Button, Field, InlineAlert, Input, Sheet, notify } from '@/design-system';
import { isApiError } from '@/lib/api';
import { useCreateIncident } from '../api';
import { loadEntryPoint } from '../use-door-paths';

/** Pessoa que diz ter ingresso, mas não está na base: fica registrada como ocorrência para a organização. */
export function NotInBaseSheet({
  open,
  onOpenChange,
  initialName = '',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName?: string;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Fora da base"
      description="Registra a ocorrência. A pessoa não entra no sistema por aqui."
    >
      {open ? <NotInBaseForm onDone={() => onOpenChange(false)} initialName={initialName} /> : null}
    </Sheet>
  );
}

function NotInBaseForm({ onDone, initialName }: { onDone: () => void; initialName: string }) {
  const mutation = useCreateIncident();
  const [personName, setPersonName] = useState(initialName);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = personName.trim();
    if (name.length < 2) {
      setError('Informe o nome da pessoa.');
      return;
    }
    setError(null);
    const entryPoint = loadEntryPoint().trim();
    mutation.mutate(
      {
        kind: 'NOT_IN_BASE',
        personName: name,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(entryPoint ? { entryPoint } : {}),
      },
      {
        onSuccess: () => {
          notify.success('Ocorrência registrada para a organização.');
          onDone();
        },
        onError: (failure) => setError(isApiError(failure) ? failure.message : 'Não foi possível registrar.'),
      },
    );
  };

  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      <Field label="Nome da pessoa" required>
        <Input value={personName} onChange={(event) => setPersonName(event.target.value)} autoComplete="off" />
      </Field>
      <Field label="Observação" hint="Opcional. Ex.: diz ter comprado pelo WhatsApp.">
        <Input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} autoComplete="off" />
      </Field>
      <Button type="submit" variant="primary" size="xl" fullWidth loading={mutation.isPending}>
        Registrar ocorrência
      </Button>
    </form>
  );
}
