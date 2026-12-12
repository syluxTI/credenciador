import {
  createStaffUserRequestSchema,
  ROLE_LABELS,
  ROLES,
  updateStaffUserRequestSchema,
  type CreateStaffUserRequest,
  type Role,
  type UpdateStaffUserRequest,
} from '@credenciador/shared';
import { useState } from 'react';
import { Button, Checkbox, DocumentInput, Field, Input, InlineAlert, Select } from '@/design-system';
import { isApiError } from '@/lib/api';
import { useLeaders } from '../queries';
import type { StaffFormValues } from '../form-values';

const NO_LEADER = 'none';

/** Formulário de pessoa da equipe (cadastro e edição). Valida com o mesmo schema da API antes de enviar. */
export function StaffForm(
  props: {
    initial: StaffFormValues;
    submitLabel: string;
    pending: boolean;
    error?: unknown;
    onCancel?: () => void;
  } & (
    | { mode?: 'create'; onSubmit: (body: CreateStaffUserRequest) => void }
    /** Edição: CPF e WhatsApp são opcionais (quem veio de importação pode não ter) e só vão se preenchidos. */
    | { mode: 'edit'; onSubmit: (body: UpdateStaffUserRequest) => void }
  ),
) {
  const { initial, submitLabel, pending, error, onCancel } = props;
  const editing = props.mode === 'edit';
  const [values, setValues] = useState<StaffFormValues>(initial);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const leaders = useLeaders();
  const set = <K extends keyof StaffFormValues>(key: K, value: StaffFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const toggleRole = (role: Role, checked: boolean) =>
    set('roles', checked ? ROLES.filter((r) => r === role || values.roles.includes(r)) : values.roles.filter((r) => r !== role));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const schema = editing ? updateStaffUserRequestSchema : createStaffUserRequestSchema;
    const parsed = schema.safeParse({
      name: values.name,
      ...(values.displayName.trim() ? { displayName: values.displayName.trim() } : {}),
      ...(editing && !values.cpf.trim() ? {} : { cpf: values.cpf }),
      ...(editing && !values.whatsapp.trim() ? {} : { whatsapp: values.whatsapp }),
      email: values.email.trim() || null,
      roles: values.roles,
      teamName: values.teamName.trim() || null,
      leaderId: values.leaderId || null,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        next[key] ??= issue.message;
      }
      setIssues(next);
      return;
    }
    setIssues({});
    if (props.mode === 'edit') props.onSubmit(parsed.data as UpdateStaffUserRequest);
    else props.onSubmit(parsed.data as CreateStaffUserRequest);
  };

  const serverMessage = isApiError(error) ? error.message : error ? 'Não foi possível salvar. Tente de novo.' : null;
  const leaderOptions = [
    { value: NO_LEADER, label: 'Sem líder' },
    ...(leaders.data?.items ?? []).map((l) => ({ value: l.id, label: l.displayName })),
  ];

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Nome completo" error={issues.name} required>
        <Input value={values.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" />
      </Field>
      <Field label="Nome de exibição" hint="Opcional. Se vazio, o app usa o primeiro nome e a inicial do sobrenome." error={issues.displayName}>
        <Input value={values.displayName} onChange={(e) => set('displayName', e.target.value)} maxLength={40} />
      </Field>
      <Field label="CPF" error={issues.cpf} required={!editing}>
        <DocumentInput value={values.cpf} onChange={(v) => set('cpf', v)} />
      </Field>
      <Field label="WhatsApp (com DDD)" error={issues.whatsapp} required={!editing}>
        <Input type="tel" inputMode="tel" value={values.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} placeholder="(21) 99999-9999" />
      </Field>
      <Field label="E-mail" hint="Opcional." error={issues.email}>
        <Input type="email" value={values.email} onChange={(e) => set('email', e.target.value)} autoComplete="off" />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-label font-semibold text-fg">Perfis</legend>
        {ROLES.map((role) => (
          <Checkbox key={role} checked={values.roles.includes(role)} onCheckedChange={(c) => toggleRole(role, c)} label={ROLE_LABELS[role]} />
        ))}
        {issues.roles ? <p role="alert" className="text-label text-danger">{issues.roles}</p> : null}
      </fieldset>
      <Field label="Time" hint="Nome do time ou da área (ex.: Portão A)." error={issues.teamName}>
        <Input value={values.teamName} onChange={(e) => set('teamName', e.target.value)} maxLength={80} />
      </Field>
      <Field label="Líder" error={issues.leaderId}>
        <Select
          value={values.leaderId || NO_LEADER}
          onValueChange={(v) => set('leaderId', v === NO_LEADER ? '' : v)}
          options={leaderOptions}
          aria-label="Líder"
        />
      </Field>
      {serverMessage ? <InlineAlert tone="danger">{serverMessage}</InlineAlert> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="primary" loading={pending}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}
