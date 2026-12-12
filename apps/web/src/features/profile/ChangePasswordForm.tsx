import { changePasswordRequestSchema, type ChangePasswordRequest } from '@credenciador/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { Button, Field, InlineAlert, PasswordInput } from '@/design-system';
import { isApiError } from '@/lib/api';
import { useChangePassword } from './queries';

/** Formulário de troca de senha (perfil e troca obrigatória). A API encerra as outras sessões. */
export function ChangePasswordForm({
  onChanged,
  submitLabel = 'Alterar senha',
}: {
  onChanged: () => void;
  submitLabel?: string;
}) {
  const change = useChangePassword();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<ChangePasswordRequest>({
    resolver: zodResolver(changePasswordRequestSchema),
    defaultValues: { currentPassword: '', newPassword: '', newPasswordConfirmation: '' },
  });
  const watched = useWatch({ control, name: 'newPassword' });
  const error = change.error && isApiError(change.error) ? change.error : null;

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => void handleSubmit((values) => change.mutate(values, { onSuccess: onChanged }))(event)}
    >
      {error ? (
        <InlineAlert tone="danger" title="Não foi possível alterar a senha">
          {error.message}
        </InlineAlert>
      ) : null}
      <Field
        label="Senha atual"
        required
        {...(errors.currentPassword?.message ? { error: errors.currentPassword.message } : {})}
      >
        <PasswordInput {...register('currentPassword')} autoComplete="current-password" />
      </Field>
      <Field
        label="Nova senha"
        required
        hint="Mínimo de 8 caracteres. Evite senhas comuns e dados pessoais."
        {...(errors.newPassword?.message ? { error: errors.newPassword.message } : {})}
      >
        <PasswordInput {...register('newPassword')} showStrength value={watched} autoComplete="new-password" />
      </Field>
      <Field
        label="Confirme a nova senha"
        required
        {...(errors.newPasswordConfirmation?.message ? { error: errors.newPasswordConfirmation.message } : {})}
      >
        <PasswordInput {...register('newPasswordConfirmation')} autoComplete="new-password" />
      </Field>
      <Button type="submit" variant="primary" size="lg" loading={change.isPending}>
        {submitLabel}
      </Button>
    </form>
  );
}
