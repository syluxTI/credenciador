import { buildWhatsappUrl, missingTemplateVariables, type ComposedTemplate } from '@credenciador/shared';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { BackButton, Button, ErrorState, InlineAlert, Skeleton, Textarea, notify } from '@/design-system';
import { EditPhoneSheet } from '@/features/participants/components/EditPhoneSheet';
import { formatWhatsapp } from '@/lib/format';
import { openExternal } from '@/lib/open-external';
import { registerWhatsappContact, useWhatsappCompose } from '../queries';

/** Mensagem por modelo (tela WhatsApp): sugerido no topo, prévia preenchida, abre o wa.me e registra o envio. */
export default function WhatsappPage() {
  const { customerId = '' } = useParams();
  const [search] = useSearchParams();
  const orderId = search.get('pedido');
  const compose = useWhatsappCompose(customerId, orderId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingPhone, setEditingPhone] = useState(false);

  if (compose.isPending) {
    return (
      <div className="flex flex-col gap-4 pt-2" aria-busy="true" aria-label="Carregando as mensagens">
        <Skeleton className="h-11 w-11 rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }
  if (compose.isError) {
    return (
      <div className="flex flex-col gap-4 pt-2">
        <BackButton to={`/clientes/${customerId}`} />
        <ErrorState title="Não foi possível carregar as mensagens" onRetry={() => void compose.refetch()} />
      </div>
    );
  }

  const { recipient, templates: list } = compose.data;
  // Sem escolha, vale o primeiro da lista: a API já devolve o sugerido no topo.
  const selected: ComposedTemplate | undefined = list.find((t) => t.id === selectedId) ?? list[0];
  const text = selected ? (drafts[selected.id] ?? selected.renderedText) : '';
  const missing = [...new Set(missingTemplateVariables(text))];
  const url = recipient.phone ? buildWhatsappUrl(recipient.phone, text) : null;
  const edited = selected ? text !== selected.renderedText : false;

  const open = () => {
    if (!selected || !url) return;
    // Abre primeiro (o navegador só permite pop-up no toque) e registra em seguida.
    openExternal(url);
    registerWhatsappContact({ customerId, templateId: selected.id, orderId: compose.data.orderId }).catch(() =>
      notify.error('A conversa foi aberta, mas o envio não ficou registrado.'),
    );
  };

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col gap-5 pb-4">
      <BackButton to={`/clientes/${customerId}`} />
      <header className="flex flex-col gap-1.5">
        <h1 className="text-h1 text-fg">Mensagem</h1>
        <p className="flex flex-wrap items-center gap-x-2 text-body-lg text-fg-muted">
          <span>
            Para {recipient.firstName} · {recipient.phone ? formatWhatsapp(recipient.phone) : 'sem WhatsApp'}
          </span>
          <button
            type="button"
            onClick={() => setEditingPhone(true)}
            className="text-label font-bold text-fg underline underline-offset-4"
          >
            {recipient.phone ? 'Editar número' : 'Informar número'}
          </button>
        </p>
      </header>

      {!recipient.phone ? (
        <InlineAlert tone="warning">
          Este cliente não tem WhatsApp válido. Informe o número para abrir a conversa.
        </InlineAlert>
      ) : null}

      {list.length === 0 ? (
        <InlineAlert tone="info">Nenhum modelo de mensagem ativo. Peça ao administrador para cadastrar.</InlineAlert>
      ) : (
        <div role="radiogroup" aria-label="Modelos de mensagem" className="flex flex-col">
          {list.map((template) => {
            const on = template.id === selected?.id;
            return (
              <button
                key={template.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setSelectedId(template.id)}
                className="flex items-center gap-3.5 border-t border-line py-3.5 text-left text-fg active:opacity-80"
              >
                <span
                  aria-hidden="true"
                  className="size-5 shrink-0 rounded-full"
                  style={{ border: on ? '6px solid var(--ac)' : '1.5px solid var(--mu)' }}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-title font-medium">{template.name}</span>
                  <span className="text-caption text-fg-muted">
                    {template.isSuggested ? 'Sugerido agora' : (template.whenLabel ?? 'Modelo livre')}
                    {template.isLocked ? ' · Texto travado' : ''}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {selected ? (
        selected.isLocked ? (
          <p data-testid="preview" className="whitespace-pre-wrap rounded-[14px] bg-surface p-4 text-body-lg">
            {selected.renderedText}
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Textarea
              aria-label="Texto da mensagem"
              data-testid="preview"
              rows={6}
              value={text}
              onChange={(event) => setDrafts((current) => ({ ...current, [selected.id]: event.target.value }))}
              className="text-body-lg"
            />
            {edited ? (
              <button
                type="button"
                className="self-start text-label font-bold underline underline-offset-4"
                onClick={() => setDrafts((current) => ({ ...current, [selected.id]: selected.renderedText }))}
              >
                Voltar ao texto do modelo
              </button>
            ) : null}
          </div>
        )
      ) : null}

      {missing.length > 0 ? (
        <InlineAlert tone="warning">
          Faltam dados para preencher: {missing.map((name) => `{${name}}`).join(', ')}.
          {selected?.isLocked ? ' Resolva no pedido antes de enviar.' : ' Ajuste o texto ou escolha outro modelo.'}
        </InlineAlert>
      ) : null}

      <div className="flex-1" />
      <Button
        variant="primary"
        size="xl"
        fullWidth
        disabled={!selected || !url || missing.length > 0}
        onClick={open}
      >
        Abrir no WhatsApp
      </Button>

      <EditPhoneSheet open={editingPhone} onOpenChange={setEditingPhone} customerId={customerId} current={recipient.phone} />
    </div>
  );
}
