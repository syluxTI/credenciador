import { newCustomerInputSchema, type NewCustomerInput } from '@credenciador/shared';
import { useState } from 'react';
import { Button, DocumentInput, Field, Input } from '@/design-system';

interface Values {
  name: string;
  document: string;
  phone: string;
  email: string;
}

/** Cadastro rápido do comprador da venda sem credenciamento (validado pelo contrato `newCustomerInputSchema`). */
export function BuyerForm({ initial, onSubmit }: { initial?: NewCustomerInput | null; onSubmit: (buyer: NewCustomerInput) => void }) {
  const [values, setValues] = useState<Values>({
    name: initial?.name ?? '',
    document: initial?.document ?? '',
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
  });
  const [issues, setIssues] = useState<Partial<Record<keyof Values, string>>>({});
  const set = (key: keyof Values, value: string) => setValues((current) => ({ ...current, [key]: value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = newCustomerInputSchema.safeParse({
      name: values.name.trim(),
      document: values.document,
      phone: values.phone.trim() === '' ? null : values.phone.trim(),
      email: values.email.trim() === '' ? null : values.email.trim(),
    });
    if (!parsed.success) {
      const next: Partial<Record<keyof Values, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof Values | undefined;
        if (key && !next[key]) next[key] = issue.message;
      }
      setIssues(next);
      return;
    }
    setIssues({});
    onSubmit(parsed.data);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4" aria-label="Dados do comprador">
      <p className="text-body text-fg-muted">Quem compra sem credenciamento muitas vezes não está na base. Informe os dados do comprador.</p>
      <Field label="Nome completo" required error={issues.name}>
        <Input autoComplete="off" value={values.name} onChange={(event) => set('name', event.target.value)} />
      </Field>
      <Field label="CPF ou CNPJ" required error={issues.document}>
        <DocumentInput value={values.document} onChange={(value) => set('document', value)} />
      </Field>
      <Field label="Telefone com DDD" hint="Opcional." error={issues.phone}>
        <Input type="tel" inputMode="tel" value={values.phone} onChange={(event) => set('phone', event.target.value)} />
      </Field>
      <Field label="E-mail" hint="Opcional." error={issues.email}>
        <Input type="email" autoComplete="off" value={values.email} onChange={(event) => set('email', event.target.value)} />
      </Field>
      <Button type="submit" variant="primary" size="xl" fullWidth>
        Continuar para o cardápio
      </Button>
    </form>
  );
}
