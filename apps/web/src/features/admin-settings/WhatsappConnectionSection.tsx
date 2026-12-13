import {
  saveWhatsappConnectionRequestSchema,
  type WhatsappConnection,
  type WhatsappConnectionState,
} from '@credenciador/shared';
import { useState } from 'react';
import { Button, ConfirmDialog, Field, InlineAlert, Input, StatusPill, notify, type StatusPillTone } from '@/design-system';
import { isApiError } from '@/lib/api';
import { useRemoveWhatsappConnection, useSaveWhatsappConnection, useWhatsappConnection } from './whatsapp-queries';

const STATE_TEXT: Record<WhatsappConnectionState, string> = {
  connected: 'Conectado',
  disconnected: 'Desconectado',
  unconfigured: 'Não configurado',
  error: 'Erro',
};

const STATE_TONE: Record<WhatsappConnectionState, StatusPillTone> = {
  connected: 'ok',
  disconnected: 'wait',
  unconfigured: 'neutral',
  error: 'wait',
};

const SOURCE_TEXT: Record<'database' | 'env', string> = {
  database: 'Conexão salva no HorsePass.',
  env: 'Conexão vinda do ambiente do servidor. Salvar aqui passa a usar esta.',
};

/** Conexão uazapi (WhatsApp) das Configurações. Só o ADMIN chega aqui; a API não devolve o token. */
export function WhatsappConnectionSection({ enabled }: { enabled: boolean }) {
  const query = useWhatsappConnection(enabled);
  const save = useSaveWhatsappConnection();
  const remove = useRemoveWhatsappConnection();
  // Campos só guardam o que foi digitado; sem digitação, valem os dados da API.
  const [draft, setDraft] = useState<{ baseUrl?: string; token: string }>({ token: '' });
  const [removing, setRemoving] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const data: WhatsappConnection | undefined = query.data;
  const baseUrl = draft.baseUrl ?? data?.baseUrl ?? '';

  const onSave = () => {
    const parsed = saveWhatsappConnectionRequestSchema.safeParse({ baseUrl, token: draft.token });
    if (!parsed.success) {
      setUrlError(parsed.error.issues[0]?.message ?? 'Confira a Server URL.');
      return;
    }
    setUrlError(null);
    save.mutate(parsed.data, {
      onSuccess: (result) => {
        setDraft({ token: '' });
        if (result.connected) notify.success('WhatsApp conectado', 'A conexão foi salva e testada.');
        else notify.error('Conexão salva, mas o WhatsApp não respondeu', result.error ?? undefined);
      },
      onError: (error) => notify.error('Não foi possível salvar a conexão', isApiError(error) ? error.message : undefined),
    });
  };

  const onRemove = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        setRemoving(false);
        setDraft({ token: '' });
        notify.success('Conexão removida');
      },
      onError: (error) => notify.error('Não foi possível remover', isApiError(error) ? error.message : undefined),
    });

  return (
    <section className="grid gap-2" aria-label="WhatsApp (uazapi)" data-testid="settings-whatsapp">
      <h3 className="text-label font-semibold uppercase tracking-wide text-fg-muted">WhatsApp (uazapi)</h3>
      <div className="grid gap-3 rounded-2xl border border-line bg-surface p-3">
        <p className="text-body text-fg-muted">Usada para enviar os acessos da equipe pelo WhatsApp.</p>
        {query.isPending && enabled ? (
          <p className="text-body text-fg-muted">Carregando…</p>
        ) : query.isError || !data ? (
          <InlineAlert tone="danger">Não foi possível carregar a conexão do WhatsApp.</InlineAlert>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={STATE_TONE[data.state]}>{STATE_TEXT[data.state]}</StatusPill>
              {data.source ? <span className="text-label text-fg-muted">{SOURCE_TEXT[data.source]}</span> : null}
            </div>
            {data.state === 'error' && data.error ? <InlineAlert tone="danger">{data.error}</InlineAlert> : null}
            {data.state === 'disconnected' ? (
              <InlineAlert tone="warning">A instância existe, mas não está conectada ao WhatsApp. Conecte-a no painel da uazapi.</InlineAlert>
            ) : null}

            <Field label="Server URL" error={urlError ?? undefined} hint="Exemplo: https://sua-instancia.uazapi.com">
              <Input
                value={baseUrl}
                inputMode="url"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                onChange={(event) => setDraft((d) => ({ ...d, baseUrl: event.target.value }))}
              />
            </Field>
            <Field label="Token da instância" hint={data.configured ? 'Deixe vazio para manter o token atual.' : undefined}>
              <Input
                type="password"
                autoComplete="new-password"
                value={draft.token}
                placeholder={data.configured && data.tokenHint ? `•••• ${data.tokenHint}` : ''}
                onChange={(event) => setDraft((d) => ({ ...d, token: event.target.value }))}
              />
            </Field>

            <div className="flex flex-wrap gap-2">
              <Button variant="primary" loading={save.isPending} onClick={onSave}>
                Salvar e testar
              </Button>
              {data.configured ? (
                <Button variant="ghost" className="underline" onClick={() => setRemoving(true)}>
                  Remover conexão
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={removing}
        onOpenChange={(open) => !open && setRemoving(false)}
        title="Remover conexão do WhatsApp?"
        description="Os envios de acesso param até uma nova conexão ser salva. Nada é apagado na uazapi."
        confirmLabel="Remover"
        tone="danger"
        loading={remove.isPending}
        onConfirm={onRemove}
      />
    </section>
  );
}
