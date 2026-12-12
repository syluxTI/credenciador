import { AREA_MAX_LENGTH, createAreaParticipantRequestSchema } from '@credenciador/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button, DocumentInput, Field, InlineAlert, Input, PageHeader, notify } from '@/design-system';
import { useCreateAreaParticipant } from '@/features/customers/api';
import { isApiError } from '@/lib/api';

export default function NewAreaParticipantPage() {
  const navigate = useNavigate();
  const mutation = useCreateAreaParticipant();
  const [form, setForm] = useState({ name: '', area: '', document: '', phone: '', email: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (value: string) => setForm((previous) => ({ ...previous, [key]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = createAreaParticipantRequestSchema.safeParse({
      name: form.name,
      area: form.area,
      ...(form.document.trim() ? { document: form.document } : {}),
      ...(form.phone.trim() ? { phone: form.phone } : {}),
      ...(form.email.trim() ? { email: form.email } : {}),
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setFailure(null);
    mutation.mutate(parsed.data, {
      onSuccess: (created) => {
        notify.success('Participante cadastrado. Ingresso emitido e pendente de credenciamento.');
        void navigate(`/credenciamento/ingresso/${created.ticketId}`);
      },
      onError: (error) => setFailure(isApiError(error) ? error.message : 'Não foi possível cadastrar. Tente novamente.'),
    });
  };

  return (
    <div className="mx-auto grid w-full max-w-md gap-4" data-testid="new-area-participant-page">
      <PageHeader
        title="Adicionar por nome e área"
        description="Só nome e área são obrigatórios. A etiqueta sai com o nome e a área, e o ingresso fica pendente de credenciamento."
        back="/painel/participantes"
      />
      <form className="grid gap-4" onSubmit={submit} noValidate>
        {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
        <Field label="Nome completo" required error={errors['name']}>
          <Input value={form.name} onChange={(event) => set('name')(event.target.value)} autoComplete="off" />
        </Field>
        <Field label="Área" required hint="Sai na etiqueta abaixo do nome (ex.: Imprensa, Staff, Palestrante)." error={errors['area']}>
          <Input value={form.area} onChange={(event) => set('area')(event.target.value)} maxLength={AREA_MAX_LENGTH} autoComplete="off" />
        </Field>
        <Field label="CPF ou CNPJ" hint="Opcional." error={errors['document']}>
          <DocumentInput value={form.document} onChange={set('document')} autoComplete="off" />
        </Field>
        <Field label="Telefone (com DDD)" hint="Opcional." error={errors['phone']}>
          <Input type="tel" inputMode="tel" value={form.phone} onChange={(event) => set('phone')(event.target.value)} autoComplete="off" />
        </Field>
        <Field label="E-mail" hint="Opcional." error={errors['email']}>
          <Input type="email" inputMode="email" value={form.email} onChange={(event) => set('email')(event.target.value)} autoComplete="off" />
        </Field>
        <Button type="submit" variant="primary" size="xl" fullWidth loading={mutation.isPending} data-testid="area-participant-submit">
          Cadastrar e abrir o ingresso
        </Button>
      </form>
    </div>
  );
}
