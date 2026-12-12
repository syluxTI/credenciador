import { sessionResponseSchema } from '@credenciador/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, InlineAlert, PasswordInput, Sheet } from '@/design-system';
import { setSession } from '@/features/auth/session';
import { apiFetch, isApiError } from '@/lib/api';

export interface ReauthSheetProps {
  open: boolean;
  /** Texto de contexto (sessão expirada com leitura pendente, ou aviso de expiração). */
  pending: boolean;
  onSuccess: () => void;
  onCancel: () => void;
}

/**
 * Reautenticação sem sair da tela (docs/04 §8.6): a leitura pendente e o requestId ficam preservados e
 * são reenviados depois do login. Não navega e não limpa o cache.
 */
export function ReauthSheet({ open, pending, onSuccess, onCancel }: ReauthSheetProps) {
  const client = useQueryClient();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const id = identifier.trim();
    if (!id || !password) {
      setError('Informe CPF, WhatsApp ou e-mail e a senha.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await apiFetch('/auth/login', {
        method: 'POST',
        body: { identifier: id, password },
        schema: sessionResponseSchema,
        skipUnauthorizedEvent: true,
      });
      setSession(client, session);
      setPassword('');
      onSuccess();
    } catch (cause) {
      setError(isApiError(cause) ? cause.message : 'Não foi possível entrar. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
      title="Entre de novo"
      description={
        pending
          ? 'Sua sessão expirou. Entre para concluir esta leitura: nada foi registrado ainda.'
          : 'Entre de novo agora para não ser interrompido durante o credenciamento.'
      }
    >
      <form onSubmit={(event) => void submit(event)} className="grid gap-4" noValidate>
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
        <Field label="CPF, WhatsApp ou e-mail">
          <Input
            autoComplete="username"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
          />
        </Field>
        <Field label="Senha">
          <PasswordInput autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </Field>
        <Button type="submit" variant="primary" size="xl" fullWidth loading={busy}>
          Entrar e continuar
        </Button>
      </form>
    </Sheet>
  );
}
