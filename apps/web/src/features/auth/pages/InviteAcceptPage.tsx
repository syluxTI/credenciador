import {
  inviteAcceptRequestSchema,
  invitePreviewSchema,
  newPasswordSchema,
  ROLE_LABELS,
  type InvitePreview,
  sessionResponseSchema,
  type SessionResponse,
} from '@credenciador/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { LOGIN_PATH, WELCOME_PATH } from '@/app/paths';
import { Button, ErrorState, Field, InlineAlert, notify, PasswordInput } from '@/design-system';
import { useUploadPhoto } from '@/features/profile/queries';
import { PhotoPicker } from '@/features/shared/PhotoPicker';
import { apiFetch, isApiError } from '@/lib/api';
import { ExperienceLoading } from '@/features/opening/ExperienceLoading';
import { setSession } from '../session';

/** Lê o token do fragmento (`/convite#<token>`). Sem efeitos colaterais (seguro sob StrictMode). */
function readTokenFromHash(): string {
  try {
    return decodeURIComponent(window.location.hash.replace(/^#/, '')).trim();
  } catch {
    return '';
  }
}

/** Tira o token da barra de endereço (não fica no histórico nem em compartilhamento da tela). */
function clearHash(): void {
  if (!window.location.hash) return;
  try {
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  } catch {
    /* ambiente sem History API: o token continua só em memória */
  }
}

const formSchema = z
  .object({
    password: newPasswordSchema,
    passwordConfirmation: z.string({ error: 'Confirme a senha' }).min(1, 'Confirme a senha'),
  })
  .refine((data) => data.password === data.passwordConfirmation, {
    path: ['passwordConfirmation'],
    error: 'As senhas não conferem',
  });
type FormValues = z.input<typeof formSchema>;

function rolesText(roles: InvitePreview['roles']): string {
  const labels = roles.map((r) => ROLE_LABELS[r]);
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} e ${labels[labels.length - 1]}`;
}

/**
 * Primeiro acesso da equipe (protótipo Acesso): "Olá, Mariana.", foto (câmera ou galeria), senha e Entrar.
 * Fluxo: inspeciona o convite → aceita (cria senha + sessão) → envia a foto → Bem-vindo.
 */
export default function InviteAcceptPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [token] = useState(readTokenFromHash);
  useEffect(clearHash, []);
  const [photo, setPhoto] = useState<File | null>(null);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);
  const uploadPhoto = useUploadPhoto();

  const inspect = useQuery({
    queryKey: ['invite', 'inspect', token],
    queryFn: () =>
      apiFetch('/auth/invite/inspect', {
        method: 'POST',
        body: { token },
        schema: invitePreviewSchema,
        skipUnauthorizedEvent: true,
      }),
    enabled: token.length > 0,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const accept = useMutation({
    mutationFn: (password: { password: string; passwordConfirmation: string }): Promise<SessionResponse> =>
      apiFetch('/auth/invite/accept', {
        method: 'POST',
        body: inviteAcceptRequestSchema.parse({ token, ...password }),
        schema: sessionResponseSchema,
        skipUnauthorizedEvent: true,
      }),
  });

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '', passwordConfirmation: '' },
  });
  const password = useWatch({ control, name: 'password' });

  const submit = async (values: FormValues) => {
    try {
      const session = await accept.mutateAsync({
        password: values.password,
        passwordConfirmation: values.passwordConfirmation,
      });
      client.clear();
      setSession(client, session);
      if (photo) {
        try {
          await uploadPhoto.mutateAsync(photo);
        } catch {
          notify.error('Não foi possível enviar a foto', 'Seu acesso está pronto. Envie a foto depois, no Perfil.');
        }
      }
      void navigate(WELCOME_PATH, { replace: true });
    } catch {
      /* o erro aparece no alerta (accept.error) */
    }
  };

  if (!token) return <InvalidInvite description="Abra o link completo que você recebeu no WhatsApp." />;
  if (inspect.isPending) return <ExperienceLoading label="Abrindo seu convite" />;
  if (inspect.isError) {
    if (isApiError(inspect.error) && inspect.error.isNetwork) {
      return <ErrorState description={inspect.error.message} onRetry={() => void inspect.refetch()} />;
    }
    return <InvalidInvite />;
  }
  const invite = inspect.data;
  const error = accept.error && isApiError(accept.error) ? accept.error : null;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-8 px-7 pb-10 pt-14">
      <header className="flex flex-col gap-2.5">
        <h1 className="text-[28px] font-bold leading-[1.2] text-fg">Olá, {invite.firstName}.</h1>
        <p className="text-[15px] leading-[1.55] text-fg-muted">
          Você está na equipe do {invite.eventName ?? 'evento'} com o perfil {rolesText(invite.roles)}
          {invite.teamName ? `, time ${invite.teamName}` : ''}.{' '}
          {invite.replacesPassword ? 'Crie uma nova senha para voltar a entrar.' : 'Complete seu acesso.'}
        </p>
      </header>

      <form noValidate className="flex flex-1 flex-col gap-8" onSubmit={(event) => void handleSubmit(submit)(event)}>
        <PhotoPicker imageUrl={preview} onSelect={setPhoto} disabled={accept.isPending}>
          <div className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold text-fg">Sua foto</span>
            <span className="text-[13px] leading-[1.45] text-fg-muted">Aparece no ranking e no telão.</span>
          </div>
        </PhotoPicker>

        {error ? (
          <InlineAlert tone="danger" title="Não foi possível concluir">
            {error.message}
          </InlineAlert>
        ) : null}

        <Field
          label="Crie uma senha"
          required
          {...(errors.password?.message ? { error: errors.password.message } : {})}
        >
          <PasswordInput {...register('password')} showStrength value={password} autoComplete="new-password" />
        </Field>
        <Field
          label="Repita a senha"
          required
          {...(errors.passwordConfirmation?.message ? { error: errors.passwordConfirmation.message } : {})}
        >
          <PasswordInput {...register('passwordConfirmation')} autoComplete="new-password" />
        </Field>

        <div className="mt-auto flex flex-col gap-4">
          <p className="text-[13px] leading-[1.5] text-fg-muted">
            Depois de entrar, adicione o HorsePass à tela de início para receber os avisos de venda e da meta.
          </p>
          <Button
            type="submit"
            variant="brand"
            size="xl"
            fullWidth
            className="rounded-[14px]"
            loading={accept.isPending || uploadPhoto.isPending}
          >
            Entrar
          </Button>
        </div>
      </form>
    </main>
  );
}

function InvalidInvite({ description }: { description?: string }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-7 py-10 text-center">
      <h1 className="text-h1 text-fg">Convite indisponível</h1>
      <p className="text-body text-fg-muted">
        {description ??
          'Este convite não existe mais, já foi usado ou expirou (vale por 48 horas). Peça um novo ao admin do evento.'}
      </p>
      <Button variant="brand" size="lg" asChild>
        <Link to={LOGIN_PATH}>Ir para o login</Link>
      </Button>
    </main>
  );
}
