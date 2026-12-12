import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  revokeTicketRequestSchema,
  ticketDetailSchema,
  VALIDATION_METHOD_LABELS,
  type TicketDetail,
} from '@credenciador/shared';
import { Ban, QrCode, Undo2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  KeyValue,
  Modal,
  notify,
  PageHeader,
  Skeleton,
  StatusBadge,
  Textarea,
} from '@/design-system';
import { apiFetch, isApiError } from '@/lib/api';
import { formatDateTime, NOT_INFORMED } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { TicketQrCard, ticketQrQueryKey } from '../components/TicketQrCard';
import { formatDay, ORIGIN_LABELS, SOURCE_LABELS } from '../labels';

type Action = 'restore' | 'reissue';

/** Revogação com motivo obrigatório. */
function RevokeModal({
  ticketId,
  open,
  onOpenChange,
  onDone,
}: {
  ticketId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (data: TicketDetail) => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const mutation = useMutation({
    mutationFn: (body: { reason: string }) =>
      apiFetch(`/tickets/${ticketId}/revoke`, { method: 'POST', body, schema: ticketDetailSchema }),
    onSuccess: (data) => {
      notify.success('Ingresso revogado');
      onDone(data);
      onOpenChange(false);
    },
    onError: (e) => notify.error('Não foi possível revogar', isApiError(e) ? e.message : undefined),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = revokeTicketRequestSchema.safeParse({ reason });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Informe o motivo');
      return;
    }
    setError(undefined);
    mutation.mutate(parsed.data);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Revogar ingresso"
      description="O titular deixa de ser autorizado na porta e o QR Code do celular passa a ser recusado. Você pode restaurar depois."
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Motivo da revogação" required error={error} hint="Fica registrado na auditoria.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" variant="danger" loading={mutation.isPending}>
            Revogar ingresso
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function TicketDetailPage() {
  const { ticketId = '' } = useParams();
  const client = useQueryClient();
  const [revoking, setRevoking] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  // Depois de reemitir, o cartão do QR destaca o QR novo e a impressão da etiqueta.
  const [reissued, setReissued] = useState(false);

  const query = useQuery({
    queryKey: queryKeys.tickets.detail(ticketId),
    queryFn: ({ signal }) => apiFetch(`/tickets/${ticketId}`, { schema: ticketDetailSchema, signal }),
    enabled: ticketId !== '',
  });

  const store = (data: TicketDetail) => {
    client.setQueryData(queryKeys.tickets.detail(ticketId), data);
    void client.invalidateQueries({ queryKey: queryKeys.tickets.all });
    void client.invalidateQueries({ queryKey: queryKeys.customers.all });
  };

  const run = useMutation({
    mutationFn: (kind: Action) =>
      apiFetch(`/tickets/${ticketId}/${kind}`, { method: 'POST', schema: ticketDetailSchema }),
    onSuccess: (data, kind) => {
      store(data);
      notify.success(kind === 'restore' ? 'Ingresso restaurado' : 'QR Code reemitido');
      setAction(null);
      if (kind === 'reissue') setReissued(true);
      void client.invalidateQueries({ queryKey: ticketQrQueryKey(ticketId) });
    },
    onError: (e) => {
      setAction(null);
      // Estado mudou (ex.: já validado na porta): recarrega para mostrar a situação real.
      void query.refetch();
      notify.error('Não foi possível concluir', isApiError(e) ? e.message : undefined);
    },
  });

  if (query.isPending)
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando ingresso">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  if (query.isError) {
    return isApiError(query.error) && query.error.status === 404 ? (
      <EmptyState title="Ingresso não encontrado" description="Ele pode ter sido removido." />
    ) : (
      <ErrorState onRetry={() => void query.refetch()} />
    );
  }
  const t = query.data;
  const canRevoke = t.status === 'PENDING';
  const canRestore = t.status === 'REVOKED';
  const canReissue = t.status === 'PENDING' && t.digitalIssuedAt !== null;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        back="/painel/ingressos"
        title={t.customer.name}
        description={t.event.name}
        actions={
          <>
            {canReissue ? (
              <Button variant="secondary" leftIcon={<QrCode />} onClick={() => setAction('reissue')}>
                Reemitir QR Code
              </Button>
            ) : null}
            {canRestore ? (
              <Button variant="secondary" leftIcon={<Undo2 />} onClick={() => setAction('restore')}>
                Restaurar
              </Button>
            ) : null}
            {canRevoke ? (
              <Button variant="danger" leftIcon={<Ban />} onClick={() => setRevoking(true)}>
                Revogar
              </Button>
            ) : null}
          </>
        }
      />

      {t.status === 'VALIDATED' ? (
        <InlineAlert tone="info" title="Ingresso já utilizado">
          Um ingresso credenciado não pode ser revogado nem ter o QR Code reemitido.
        </InlineAlert>
      ) : null}
      {t.status === 'REVOKED' ? (
        <InlineAlert tone="danger" title="Ingresso sem autorização">
          Motivo: {t.revokedReason ?? 'não informado'}
          {t.revokedAt ? ` · em ${formatDateTime(t.revokedAt)}` : ''}
        </InlineAlert>
      ) : null}

      {t.status !== 'REVOKED' && t.digitalIssuedAt !== null ? <TicketQrCard ticketId={ticketId} reissued={reissued} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>Ingresso</CardTitle>
        </CardHeader>
        <CardContent>
          <KeyValue
            columns={2}
            items={[
              { label: 'Situação', value: <StatusBadge kind="ticket" status={t.status} /> },
              { label: 'Categoria', value: t.category ?? NOT_INFORMED },
              {
                label: 'Titular',
                value: (
                  <Link className="text-brand-text underline" to={`/painel/participantes/${t.customer.id}`}>
                    {t.customer.name}
                  </Link>
                ),
              },
              { label: t.customer.documentType, value: <span className="font-mono">{t.customer.documentMasked}</span> },
              { label: 'Origem', value: `${SOURCE_LABELS[t.source]} · ${ORIGIN_LABELS[t.origin]}` },
              { label: 'Número do pedido', value: t.externalOrderId ?? NOT_INFORMED },
              { label: 'Código externo do ingresso', value: <span className="font-mono">{t.externalTicketId ?? NOT_INFORMED}</span> },
              {
                label: 'Primeiro check-in',
                value: t.validatedAt
                  ? `${formatDateTime(t.validatedAt)}${t.validatedByName ? ` por ${t.validatedByName}` : ''}`
                  : 'Ainda não',
              },
              {
                label: 'Dias com check-in',
                value: t.checkinDays.length > 0 ? t.checkinDays.map((day) => formatDay(day)).join(' · ') : NOT_INFORMED,
              },
              { label: 'Criado em', value: formatDateTime(t.createdAt) },
            ]}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Credencial digital</CardTitle>
        </CardHeader>
        <CardContent>
          {t.digitalIssuedAt ? (
            <KeyValue
              columns={2}
              items={[
                { label: 'Emitida em', value: formatDateTime(t.digitalIssuedAt) },
                {
                  label: 'Reemissões do QR',
                  value: t.tokenVersion === 0 ? <Badge tone="neutral">Original</Badge> : `${t.tokenVersion}`,
                },
              ]}
            />
          ) : (
            <p className="text-body text-fg-muted">A credencial digital ainda não foi emitida.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tentativas de credenciamento</CardTitle>
        </CardHeader>
        <CardContent>
          {t.validations.length === 0 ? (
            <p className="text-body text-fg-muted">Nenhuma tentativa registrada para este ingresso.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {t.validations.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3 last:border-0">
                  <div className="flex flex-col gap-1">
                    <StatusBadge kind="validation" status={v.outcome} />
                    <span className="text-label text-fg-muted">
                      {VALIDATION_METHOD_LABELS[v.method]} · por {v.validatedBy.name}
                    </span>
                  </div>
                  <time className="text-label text-fg-muted" dateTime={v.createdAt}>
                    {formatDateTime(v.createdAt)}
                    {v.entryPoint ? ` · ${v.entryPoint}` : ''}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      {revoking ? <RevokeModal ticketId={t.id} open onOpenChange={setRevoking} onDone={store} /> : null}
      <ConfirmDialog
        open={action === 'restore'}
        onOpenChange={(o) => !o && setAction(null)}
        title="Restaurar ingresso?"
        description="O titular volta a ser autorizado e poderá ser credenciado normalmente. A credencial digital existente volta a valer."
        confirmLabel="Restaurar ingresso"
        loading={run.isPending}
        onConfirm={() => run.mutate('restore')}
      />
      <ConfirmDialog
        open={action === 'reissue'}
        onOpenChange={(o) => !o && setAction(null)}
        title="Reemitir o QR Code?"
        description="Será gerado um novo QR Code e um novo código digitável. O QR Code e o código anteriores, inclusive impressos ou salvos no celular do titular, deixam de valer imediatamente."
        confirmLabel="Reemitir QR Code"
        tone="danger"
        loading={run.isPending}
        onConfirm={() => run.mutate('reissue')}
      />
    </div>
  );
}
