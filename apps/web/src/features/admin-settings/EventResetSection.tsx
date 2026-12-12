import {
  BASELINE_CONFIRM_WORD,
  RESET_CONFIRM_WORD,
  eventResetBaselineSchema,
  eventResetPreviewSchema,
  eventResetResultSchema,
  type EventResetCounts,
  type EventResetResult,
} from '@credenciador/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Field, InlineAlert, Input, Modal, notify } from '@/design-system';
import { useCurrentEvent } from '@/features/events/queries';
import { apiFetch, isApiError } from '@/lib/api';
import { DEFAULT_TIMEZONE, formatDateTime } from '@/lib/format';
import { invalidateAllExceptSession } from '@/lib/sse-invalidation';

const RESET_KEY = ['events', 'reset'] as const;

/** "18/11 às 20h17" no fuso do evento. */
export function formatBaseline(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')} às ${get('hour')}h${get('minute')}`;
}

/** Linhas "o que será apagado" (só as que têm algo). */
export function deletionLines(c: EventResetCounts): string[] {
  const n = (value: number, one: string, many: string): string | null => (value > 0 ? `${value} ${value === 1 ? one : many}` : null);
  return [
    n(c.orders, 'pedido', 'pedidos'),
    n(c.payments, 'pagamento (com comprovante)', 'pagamentos (com comprovantes)'),
    n(c.discountRequests + c.cancellationRequests, 'pedido de aprovação', 'pedidos de aprovação'),
    n(c.validations, 'check-in ou tentativa de entrada', 'check-ins e tentativas de entrada'),
    n(c.incidents, 'ocorrência do credenciamento', 'ocorrências do credenciamento'),
    n(c.labelPrints + c.printJobs, 'registro de impressão de etiqueta', 'registros de impressão de etiquetas'),
    n(c.whatsappContacts, 'contato de WhatsApp', 'contatos de WhatsApp'),
    n(c.notices, 'aviso ou comunicado (inclusive agendado)', 'avisos e comunicados (inclusive agendados)'),
    n(c.assistantMessages, 'mensagem da assistente', 'mensagens da assistente'),
    n(c.customers, 'participante novo', 'participantes novos'),
    n(c.tickets, 'ingresso novo', 'ingressos novos'),
    n(c.imports, 'importação', 'importações'),
  ].filter((line): line is string => line !== null);
}

/** Linhas "fica como está": registros anteriores ao ponto alterados depois dele que o reset não sabe desfazer. */
export function keptLines(c: EventResetCounts): string[] {
  const n = (value: number, one: string, many: string): string | null => (value > 0 ? `${value} ${value === 1 ? one : many}` : null);
  return [
    n(c.oldOrdersKept, 'pedido anterior ao ponto com mudança depois dele (pagamento, desconto, cancelamento ou outra)', 'pedidos anteriores ao ponto com mudanças depois dele (pagamento, desconto, cancelamento ou outra)'),
    n(c.oldTicketsKept, 'ingresso anterior ao ponto restaurado, transferido ou alterado por importação depois dele', 'ingressos anteriores ao ponto restaurados, transferidos ou alterados por importação depois dele'),
    n(c.oldCustomersKept, 'participante anterior ao ponto com cadastro alterado depois dele', 'participantes anteriores ao ponto com cadastro alterado depois dele'),
  ].filter((line): line is string => line !== null);
}

/** Linhas "o que volta ao estado anterior". */
export function revertLines(c: EventResetCounts): string[] {
  const n = (value: number, one: string, many: string): string | null => (value > 0 ? `${value} ${value === 1 ? one : many}` : null);
  return [
    n(c.ticketsReverted, 'ingresso antigo volta sem os check-ins do teste', 'ingressos antigos voltam sem os check-ins do teste'),
    n(c.ticketsUnrevoked, 'ingresso revogado no teste volta a valer', 'ingressos revogados no teste voltam a valer'),
    n(c.customersContactReverted, 'participante recupera o contato anterior', 'participantes recuperam o contato anterior'),
    n(c.milestonesReopened, 'marco da meta volta a "não atingido"', 'marcos da meta voltam a "não atingido"'),
  ].filter((line): line is string => line !== null);
}

function Bullets({ title, items, empty }: { title: string; items: string[]; empty?: string }) {
  return (
    <div className="grid gap-1">
      <p className="text-label font-semibold text-fg">{title}</p>
      {items.length === 0 ? (
        <p className="text-body text-fg-muted">{empty ?? 'Nada.'}</p>
      ) : (
        <ul className="grid list-disc gap-0.5 pl-5 text-body text-fg">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Confirmação que exige digitar a palavra (RESETAR / MARCAR). */
function TypedConfirm({
  open,
  onOpenChange,
  title,
  word,
  confirmLabel,
  busy,
  error,
  onConfirm,
  children,
  tone = 'danger',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  word: string;
  confirmLabel: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  children: ReactNode;
  tone?: 'danger' | 'primary';
}) {
  const [typed, setTyped] = useState('');
  const ok = typed === word;
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        onOpenChange(next);
      }}
      title={title}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant={tone} disabled={!ok || busy} loading={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {children}
        <Field label={`Digite ${word} para confirmar`}>
          <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" autoCapitalize="characters" />
        </Field>
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
      </div>
    </Modal>
  );
}

/** Seção "Evento real" das Configurações: reset para o ponto de partida e marcação de um novo ponto. */
export function EventResetSection({ enabled }: { enabled: boolean }) {
  const client = useQueryClient();
  const event = useCurrentEvent();
  const timeZone = event.data?.timezone ?? DEFAULT_TIMEZONE;
  const [resetOpen, setResetOpen] = useState(false);
  const [baselineOpen, setBaselineOpen] = useState(false);
  const [result, setResult] = useState<EventResetResult | null>(null);

  const state = useQuery({
    queryKey: RESET_KEY,
    queryFn: ({ signal }) => apiFetch('/events/current/reset', { schema: eventResetPreviewSchema, signal }),
    enabled,
  });

  const reset = useMutation({
    mutationFn: () => apiFetch('/events/current/reset', { method: 'POST', body: { confirm: RESET_CONFIRM_WORD }, schema: eventResetResultSchema }),
    onSuccess: (data) => {
      setResult(data);
      invalidateAllExceptSession(client);
      void client.invalidateQueries({ queryKey: RESET_KEY });
    },
  });
  const baseline = useMutation({
    mutationFn: () =>
      apiFetch('/events/current/reset-baseline', { method: 'PUT', body: { confirm: BASELINE_CONFIRM_WORD }, schema: eventResetBaselineSchema }),
    onSuccess: () => {
      setBaselineOpen(false);
      void client.invalidateQueries({ queryKey: RESET_KEY });
      notify.success('Ponto de partida marcado', 'O reset passa a apagar só o que for criado a partir de agora.');
    },
  });

  const data = state.data;
  const errorOf = (error: unknown): string | null => (error ? (isApiError(error) ? error.message : 'Não foi possível concluir. Tente de novo.') : null);

  return (
    <section className="grid gap-2" aria-label="Evento real" data-testid="settings-event-reset">
      <h3 className="text-label font-semibold uppercase tracking-wide text-fg-muted">Evento real</h3>
      <div className="grid gap-3 rounded-2xl border border-line bg-surface p-3">
        {state.isPending ? (
          <p className="text-body text-fg-muted">Carregando…</p>
        ) : state.isError || !data ? (
          <InlineAlert tone="danger">Não foi possível carregar o estado do reset.</InlineAlert>
        ) : (
          <>
            <p className="text-body text-fg">
              {data.baselineAt ? <>Ponto de partida: <b>{formatBaseline(data.baselineAt, timeZone)}</b></> : 'Ponto de partida: ainda não definido'}
            </p>
            <p className="text-body text-fg-muted">
              Depois dos testes, o reset apaga tudo o que foi criado depois do ponto de partida (pedidos, pagamentos, check-ins, avisos,
              importações e os participantes que vieram nelas). A equipe e os perfis atribuídos continuam.
              {data.allowedUntil ? ` Só é possível até ${formatDateTime(data.allowedUntil, timeZone)}, o início do evento.` : ''}
            </p>
            {!data.allowed && data.reason ? (
              <InlineAlert tone="warning" title="Reset indisponível">
                {data.reason}
              </InlineAlert>
            ) : null}
            <Button
              variant="danger"
              disabled={!data.allowed}
              onClick={() => {
                reset.reset();
                setResult(null);
                setResetOpen(true);
                // a prévia pode ter mudado desde que as Configurações abriram
                void state.refetch();
              }}
            >
              Resetar para o evento real
            </Button>
            <Button
              variant="secondary"
              disabled={!data.canMarkBaseline}
              onClick={() => {
                baseline.reset();
                setBaselineOpen(true);
              }}
            >
              Marcar agora como ponto de partida
            </Button>
          </>
        )}
      </div>

      {data && !result ? (
        <TypedConfirm
          open={resetOpen}
          onOpenChange={setResetOpen}
          title="Resetar para o evento real"
          word={RESET_CONFIRM_WORD}
          confirmLabel="Resetar agora"
          busy={reset.isPending}
          error={errorOf(reset.error)}
          onConfirm={() => reset.mutate()}
        >
          <p className="text-body text-fg">Isto não pode ser desfeito.</p>
          <Bullets title="Será apagado" items={deletionLines(data.preview)} empty="Nada foi criado depois do ponto de partida." />
          <Bullets title="Volta ao estado anterior" items={revertLines(data.preview)} empty="Nenhum ingresso, contato ou marco para reverter." />
          {keptLines(data.preview).length > 0 ? (
            <InlineAlert tone="warning" title="Fica como está (confira depois)">
              <ul className="grid list-disc gap-0.5 pl-5">
                {keptLines(data.preview).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </InlineAlert>
          ) : null}
          <p className="text-body text-fg-muted">
            A equipe e os perfis atribuídos continuam, assim como o cardápio, o cronograma, a configuração da meta e a auditoria. Um QR
            reemitido durante o teste não volta ao código anterior.
          </p>
        </TypedConfirm>
      ) : null}

      <Modal
        open={resetOpen && result !== null}
        onOpenChange={(next) => {
          setResetOpen(next);
          if (!next) setResult(null);
        }}
        title="Reset concluído"
        footer={<Button onClick={() => { setResetOpen(false); setResult(null); }}>Fechar</Button>}
      >
        {result ? (
          <div className="grid gap-4" data-testid="reset-result">
            <Bullets title="Foi apagado" items={deletionLines(result.counts)} empty="Nada precisou ser apagado." />
            <Bullets title="Voltou ao estado anterior" items={revertLines(result.counts)} empty="Nada precisou ser revertido." />
            {keptLines(result.counts).length > 0 ? (
              <Bullets title="Ficou como estava (confira)" items={keptLines(result.counts)} />
            ) : null}
            <p className="text-body text-fg-muted">As telas foram atualizadas. A equipe e os perfis continuam.</p>
          </div>
        ) : null}
      </Modal>

      <TypedConfirm
        open={baselineOpen}
        onOpenChange={setBaselineOpen}
        title="Marcar agora como ponto de partida"
        word={BASELINE_CONFIRM_WORD}
        confirmLabel="Marcar agora"
        busy={baseline.isPending}
        error={errorOf(baseline.error)}
        onConfirm={() => baseline.mutate()}
        tone="primary"
      >
        <p className="text-body text-fg">
          Use depois de cadastrar dados reais (por exemplo, importar participantes) e antes de testar de novo. A partir de agora, o reset apaga
          só o que for criado depois deste momento e preserva o que já está cadastrado, inclusive o que sobrou de testes anteriores. Não
          dá para voltar o ponto para trás.
        </p>
      </TypedConfirm>
    </section>
  );
}
