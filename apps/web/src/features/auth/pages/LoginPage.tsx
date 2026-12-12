import { loginRequestSchema, type LoginRequest } from '@credenciador/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { CHANGE_PASSWORD_PATH, safeNextPath, WELCOME_PATH } from '@/app/paths';
import { BrandLogo, Button, Field, InlineAlert, Input, PasswordInput } from '@/design-system';
import { usePublicConfig } from '@/features/events/queries';
import { homeFor } from '../roles';
import { loginErrorMessage } from '../login-errors';
import { useLogin, useSession } from '../session';

/**
 * Entrar: CPF, WhatsApp (com DDD) ou e-mail + senha. Mesma identidade da abertura. Sucesso leva ao Bem-vindo
 * (que mostra o Carregando) ou, se a sessão expirou numa tela, de volta a ela (?next=).
 */
export default function LoginPage() {
  const [params] = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const navigate = useNavigate();
  const { user } = useSession();
  const login = useLogin();
  const config = usePublicConfig();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginRequest>({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { identifier: '', password: '' },
  });

  const submit = (values: LoginRequest) => {
    login.mutate(
      { ...values, identifier: values.identifier.trim() },
      {
        onSuccess: (session) => {
          void navigate(
            session.user.mustChangePassword ? CHANGE_PASSWORD_PATH : (next ?? WELCOME_PATH),
            { replace: true },
          );
        },
      },
    );
  };

  // Quem já está logado e abre /entrar vai direto ao início (o login recém-feito navega pelo onSuccess).
  if (user && !login.isPending && !login.isSuccess) {
    return <Navigate to={user.mustChangePassword ? CHANGE_PASSWORD_PATH : (next ?? homeFor(user.roles))} replace />;
  }

  const eventName = config.data?.event?.name ?? null;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-6 pb-9 pt-12">
      <div className="flex justify-center">
        <BrandLogo brand="brl" height={34} />
      </div>

      <header className="flex flex-col items-center gap-1 text-center">
        <img
          src="/brand/coruja_laranja.png"
          alt=""
          aria-hidden="true"
          width={120}
          height={120}
          className="h-[120px] w-[120px] rounded-3xl"
          draggable={false}
        />
        <h1 className="mt-2 text-h1 text-fg">Entrar no Mirante</h1>
        <p className="text-body text-fg-muted">Use o CPF, o WhatsApp ou o e-mail do seu cadastro.</p>
      </header>

      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(event) => void handleSubmit(submit)(event)}
      >
        {login.isError ? (
          <InlineAlert tone="danger" title="Não foi possível entrar">
            {loginErrorMessage(login.error)}
          </InlineAlert>
        ) : null}

        <Field
          label="CPF, WhatsApp ou e-mail"
          required
          {...(errors.identifier?.message ? { error: errors.identifier.message } : {})}
        >
          <Input
            {...register('identifier')}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="CPF, (11) 99999-9999 ou e-mail"
          />
        </Field>

        <Field label="Senha" required {...(errors.password?.message ? { error: errors.password.message } : {})}>
          <PasswordInput {...register('password')} autoComplete="current-password" />
        </Field>

        <Button type="submit" variant="brand" size="xl" fullWidth className="rounded-[16px]" loading={login.isPending}>
          Entrar
        </Button>
      </form>

      <p className="text-center text-caption text-fg-muted">
        Primeiro acesso ou esqueceu a senha? Abra o link do convite enviado pela organização do evento ou peça um
        novo ao admin.
      </p>

      <footer className="mt-auto flex flex-col items-center gap-1 text-center text-caption text-fg-subtle">
        {eventName ? <p>{eventName}</p> : null}
      </footer>
    </main>
  );
}
