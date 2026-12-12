import { ASSISTANT_QUESTION_MAX, type AssistantMessage } from '@credenciador/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BackButton,
  ConfirmDialog,
  ErrorState,
  IconSend,
  InlineAlert,
  notify,
  OwlTile,
  Skeleton,
  Spinner,
  cn,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { useAsk, useAssistantState, useClearHistory } from '../api';

function Bubble({ message }: { message: Pick<AssistantMessage, 'role' | 'content'> }) {
  const mine = message.role === 'USER';
  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
      <p
        className={cn(
          'max-w-[85%] whitespace-pre-wrap break-words text-body-lg',
          mine ? 'rounded-[22px] rounded-br-lg bg-surface-muted px-4 py-3 text-fg' : 'px-1 text-fg',
        )}
      >
        {message.content}
      </p>
    </div>
  );
}

export default function AssistantPage() {
  const state = useAssistantState();
  const ask = useAsk();
  const clear = useClearHistory();
  const [text, setText] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const messages = state.data?.messages ?? [];
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, pending]);

  const send = (question: string) => {
    const trimmed = question.trim();
    if (trimmed.length < 2 || ask.isPending) return;
    setError(null);
    setPending(trimmed);
    setText('');
    ask.mutate(trimmed, {
      onError: (e) => {
        setText(trimmed);
        setError(isApiError(e) ? e.message : 'Não foi possível falar com a Atena. Tente de novo.');
      },
      onSettled: () => setPending(null),
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(text);
  };

  const available = state.data?.available ?? false;

  let body;
  if (state.isPending) {
    body = (
      <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando a Atena">
        <Skeleton className="h-12 w-3/4" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  } else if (state.isError) {
    body = <ErrorState onRetry={() => void state.refetch()} />;
  } else if (!available) {
    body = (
      <InlineAlert tone="warning" title="Atena indisponível">
        {state.data.unavailableMessage ?? 'A Atena está indisponível no momento.'}
      </InlineAlert>
    );
  } else if (messages.length === 0 && pending === null) {
    body = (
      <p className="px-1 text-body-lg text-fg-muted">
        Pergunte sobre condições do cardápio, horários, onde fica o caixa ou como usar o app.
      </p>
    );
  } else {
    body = (
      <div className="flex flex-col gap-4" role="log" aria-live="polite" aria-label="Conversa com a Atena">
        {messages.map((message) => (
          <Bubble key={message.id} message={message} />
        ))}
        {pending !== null ? <Bubble message={{ role: 'USER', content: pending }} /> : null}
        {ask.isPending ? (
          <div className="flex items-center gap-2 px-1 text-body text-fg-muted">
            <Spinner size="sm" decorative /> A Atena está respondendo
          </div>
        ) : null}
        <div ref={endRef} />
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100dvh-9rem)] flex-col">
      <header className="mb-5 flex items-center gap-3">
        <BackButton />
        <OwlTile size="bar" className="!size-12 !rounded-[16px]" />
        <div className="min-w-0 flex-1">
          <h1 className="text-h2 text-fg">Atena</h1>
          <p className="text-body text-fg-muted">Dúvidas sobre o evento e o app</p>
        </div>
        {messages.length > 0 ? (
          <button type="button" className="min-h-11 px-2 text-label text-fg-muted" onClick={() => setConfirmClear(true)}>
            Limpar
          </button>
        ) : null}
      </header>

      <div className="flex-1">{body}</div>

      {error ? (
        <div className="mt-3">
          <InlineAlert tone="danger">{error}</InlineAlert>
        </div>
      ) : null}

      <div className="sticky bottom-[calc(6.75rem+var(--safe-bottom))] mt-4 flex flex-col gap-3 bg-canvas pt-2">
        {available && messages.length < 2 && pending === null && state.data ? (
          <div className="flex flex-wrap gap-2" aria-label="Perguntas sugeridas">
            {state.data.suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => send(suggestion)}
                className="min-h-11 rounded-full border border-line-strong px-4 text-label text-fg"
              >
                {suggestion}
              </button>
            ))}
          </div>
        ) : null}
        <form onSubmit={submit} className="flex items-center gap-2 rounded-[22px] bg-surface-muted p-2 pl-4">
          <input
            aria-label="Pergunta para a Atena"
            value={text}
            maxLength={ASSISTANT_QUESTION_MAX}
            disabled={!available || ask.isPending}
            onChange={(e) => setText(e.target.value)}
            placeholder="Pergunte para a Atena"
            className="min-h-11 min-w-0 flex-1 bg-transparent text-body-lg text-fg outline-none placeholder:text-fg-subtle"
          />
          <button
            type="submit"
            aria-label="Enviar pergunta"
            disabled={!available || ask.isPending || text.trim().length < 2}
            className="grid size-12 shrink-0 place-items-center rounded-[16px] bg-brand text-on-brand disabled:opacity-50"
          >
            <IconSend className="size-5" />
          </button>
        </form>
      </div>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Limpar a conversa?"
        description="Seu histórico com a Atena será apagado. Só você vê essa conversa."
        confirmLabel="Limpar"
        tone="danger"
        onConfirm={async () => {
          try {
            await clear.mutateAsync();
          } catch (e) {
            notify.error('Não foi possível limpar', isApiError(e) ? e.message : undefined);
          }
          setConfirmClear(false);
        }}
      />
    </div>
  );
}
