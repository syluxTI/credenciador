import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Button, InlineAlert, Sheet, Skeleton, StatusPill, notify, type StatusPillTone } from '@/design-system';
import { useWhatsappConnection } from '@/features/admin-settings/whatsapp-queries';
import { isApiError } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { useAccessMessagesOverview, useBulkAccessMessages, useCancelAccessMessages } from '../queries';

const plural = (n: number, one: string, many: string): string => `${formatNumber(n)} ${n === 1 ? one : many}`;

/** Envio em lote dos convites de primeiro acesso (só ADMIN). A confirmação é em dois passos. */
export function AccessMessagesSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const client = useQueryClient();
  const connection = useWhatsappConnection(open);
  const overview = useAccessMessagesOverview(open);
  const bulk = useBulkAccessMessages();
  const cancel = useCancelAccessMessages();
  const [confirming, setConfirming] = useState(false);

  const data = overview.data;
  const pending = data ? data.queue.queued + data.queue.sending : 0;

  // Quando a fila esvazia, a lista da equipe mostra o estado final de cada envio.
  const lastPending = useRef(pending);
  useEffect(() => {
    if (lastPending.current > 0 && pending === 0) void client.invalidateQueries({ queryKey: queryKeys.users.all });
    lastPending.current = pending;
  }, [pending, client]);

  const send = () =>
    bulk.mutate(undefined, {
      onSuccess: (result) => {
        setConfirming(false);
        notify.success(`${plural(result.queued, 'acesso entrou na fila', 'acessos entraram na fila')}`, result.skipped > 0 ? `${formatNumber(result.skipped)} ignorados` : undefined);
      },
      onError: (error) => notify.error('Não foi possível iniciar o envio', isApiError(error) ? error.message : undefined),
    });

  const stopQueue = () =>
    cancel.mutate(undefined, {
      onSuccess: (result) => notify.success(`${plural(result.canceled, 'envio cancelado', 'envios cancelados')}`),
      onError: (error) => notify.error('Não foi possível cancelar', isApiError(error) ? error.message : undefined),
    });

  const configured = Boolean(data?.configured);
  const conn = connection.data;
  const connTone: StatusPillTone = conn?.state === 'connected' ? 'ok' : conn?.state === 'unconfigured' ? 'neutral' : 'wait';
  const connText = conn
    ? { connected: 'Conectado', disconnected: 'Desconectado', unconfigured: 'Não configurado', error: 'Erro' }[conn.state]
    : 'Verificando…';
  const targets = data?.pendingTargets ?? 0;
  const busy = bulk.isPending || cancel.isPending;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setConfirming(false);
        onOpenChange(next);
      }}
      title="Enviar acessos pelo WhatsApp" description="Convites de primeiro acesso para a equipe.">
      <div className="grid gap-5" data-testid="access-messages-sheet">
        {overview.isPending ? (
          <div className="grid gap-3" aria-busy="true">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
        ) : overview.isError || !data ? (
          <InlineAlert tone="danger">Não foi possível carregar os envios. Tente de novo.</InlineAlert>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-label text-fg-muted">WhatsApp:</span>
              <StatusPill tone={connTone}>{connText}</StatusPill>
            </div>
            {conn?.state === 'error' && conn.error ? <InlineAlert tone="danger">{conn.error}</InlineAlert> : null}
            {!configured ? (
              <InlineAlert tone="warning" title="WhatsApp não configurado">
                Configure em Configurações &gt; WhatsApp para enviar os acessos.
              </InlineAlert>
            ) : null}

            <section className="grid gap-2 rounded-2xl border border-line bg-surface p-4">
              <p className="text-title font-bold text-fg">{plural(targets, 'pessoa vai receber', 'pessoas vão receber')}</p>
              <p className="text-body text-fg-muted">
                Só entram as pessoas liberadas, com WhatsApp, que ainda não entraram no HorsePass e sem convite válido enviado.
              </p>
              {confirming ? (
                <div className="grid gap-3 pt-1">
                  <p className="text-body text-fg">
                    Cada uma recebe um convite novo pelo WhatsApp. Os links anteriores deixam de valer.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="primary" loading={bulk.isPending} disabled={busy || !configured} onClick={send}>
                      Confirmar envio
                    </Button>
                    <Button variant="secondary" disabled={bulk.isPending} onClick={() => setConfirming(false)}>
                      Voltar
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="primary"
                  className="justify-self-start"
                  disabled={!configured || targets === 0 || busy}
                  onClick={() => setConfirming(true)}
                >
                  {`Enviar para ${formatNumber(targets)} ${targets === 1 ? 'pessoa' : 'pessoas'}`}
                </Button>
              )}
              {configured && targets === 0 ? <p className="text-label text-fg-muted">Ninguém para enviar agora.</p> : null}
            </section>

            <section className="grid gap-3" aria-label="Progresso dos envios">
              <h3 className="text-label font-semibold uppercase tracking-wide text-fg-muted">Progresso</h3>
              <dl className="grid grid-cols-2 gap-3">
                <Stat label="Na fila" value={data.queue.queued} />
                <Stat label="Enviando" value={data.queue.sending} />
                <Stat label="Enviados (24 h)" value={data.last24h.sent} />
                <Stat label="Falhas (24 h)" value={data.last24h.failed} />
              </dl>
              {data.queue.queued > 0 ? (
                <Button variant="secondary" className="justify-self-start" loading={cancel.isPending} disabled={busy} onClick={stopQueue}>
                  Cancelar envios na fila
                </Button>
              ) : null}
              {pending > 0 ? <p className="text-label text-fg-muted">Atualizando a cada 3 segundos enquanto há envios.</p> : null}
            </section>

          </>
        )}
      </div>
    </Sheet>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-3">
      <dt className="text-label text-fg-muted">{label}</dt>
      <dd className="text-title font-extrabold tabular-nums text-fg">{formatNumber(value)}</dd>
    </div>
  );
}
