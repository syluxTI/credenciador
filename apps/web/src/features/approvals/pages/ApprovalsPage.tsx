import { externalLinkProps } from '@/lib/open-external';
import {
  APPROVAL_STATUS_LABELS,
  CANCELLATION_KIND_LABELS,
  type ApprovalItem,
  type ListApprovalsQuery,
} from '@credenciador/shared';
import { useRef, useState } from 'react';
import {
  Button,
  EmptyState,
  ErrorState,
  IconCheck,
  notify,
  SegmentedControl,
  Skeleton,
  StatusPill,
  type StatusPillTone,
} from '@/design-system';
import { inGroup } from '@/features/auth/roles';
import { useSession } from '@/features/auth/session';
import { isApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { formatBRL } from '@/features/cashier/money';
import { DownPaymentNote } from '../components/DownPaymentNote';
import { PaymentReceipts } from '../components/PaymentReceipts';
import { DecisionDialog } from '../components/DecisionDialog';
import { useApprovals, useAttachRefundReceipt, useDecideApproval } from '../queries';

type Tab = NonNullable<ListApprovalsQuery['status']>;
type KindFilter = 'ALL' | NonNullable<ListApprovalsQuery['kind']>;

function describe(item: ApprovalItem): string {
  if (item.kind === 'DISCOUNT') {
    const percent = item.request.percentBps / 100;
    return `${percent.toLocaleString('pt-BR')}% no ${item.order.itemsLabel} para ${item.order.customerName}`;
  }
  if (item.kind === 'PAYMENT') {
    return `Pagamento de ${formatBRL(item.request.amountCents)} no pedido ${item.order.number} · ${item.order.itemsLabel}`;
  }
  return `Pedido ${item.order.number} · ${item.order.itemsLabel}`;
}

const STATUS_TONE: Record<string, StatusPillTone> = { APPROVED: 'ok', REJECTED: 'neutral', WITHDRAWN: 'neutral', PENDING: 'wait' };

function ApprovalCard({
  item,
  meId,
  canAttachRefund,
  onDecide,
}: {
  item: ApprovalItem;
  meId: string | null;
  canAttachRefund: boolean;
  onDecide: (item: ApprovalItem, approve: boolean) => void;
}) {
  const attach = useAttachRefundReceipt();
  const fileRef = useRef<HTMLInputElement>(null);
  const request = item.request;
  const pending = request.status === 'PENDING';
  const own = request.requestedBy.id === meId;
  const kindLabel = item.kind === 'DISCOUNT' ? 'Desconto' : item.kind === 'PAYMENT' ? 'Pagamento' : 'Cancelamento';
  const needsRefundReceipt =
    item.kind === 'CANCELLATION' &&
    item.request.status === 'APPROVED' &&
    item.request.kind === 'PARTIAL' &&
    !item.request.refundReceiptUrl;

  return (
    <article className="flex flex-col gap-3.5 rounded-2xl bg-surface p-[18px]" aria-label={`${kindLabel} do pedido ${item.order.number}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-label text-fg-muted">
          {kindLabel} · {request.requestedBy.displayName}
        </span>
        {!pending ? (
          <StatusPill tone={STATUS_TONE[request.status] ?? 'neutral'}>{APPROVAL_STATUS_LABELS[request.status]}</StatusPill>
        ) : null}
      </div>
      <p className="text-title font-semibold text-fg">{describe(item)}</p>
      {item.kind === 'DISCOUNT' ? (
        <p className="text-body text-fg-muted">
          De {formatBRL(item.request.fromCents)} para {formatBRL(item.request.toCents)}
        </p>
      ) : item.kind === 'PAYMENT' ? (
        <>
          <PaymentReceipts payments={item.request.payments} orderNumber={item.order.number} />
          {item.request.downPayment ? <DownPaymentNote paidCents={item.request.amountCents} info={item.request.downPayment} /> : null}
        </>
      ) : (
        <p className="text-body text-fg-muted">
          {CANCELLATION_KIND_LABELS[item.request.kind]}
          {item.request.refundCents ? ` · estorno de ${formatBRL(item.request.refundCents)}` : ''}
        </p>
      )}
      {item.kind !== 'PAYMENT' ? <p className="text-body leading-normal text-fg-muted">{item.request.reason}</p> : null}
      <p className="text-caption text-fg-muted">
        Cliente {item.order.customerName}
        {item.order.sellerDisplayName ? ` · tag ${item.order.sellerDisplayName}` : ''} · pedido {formatBRL(item.order.totalCents)}
      </p>
      {pending ? (
        own ? (
          <p className="text-label text-fg-muted">Você fez este pedido. Outra pessoa precisa decidir.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" size="lg" onClick={() => onDecide(item, false)}>
              Recusar
            </Button>
            <Button variant="primary" size="lg" onClick={() => onDecide(item, true)}>
              Aprovar
            </Button>
          </div>
        )
      ) : (
        <p className="text-label text-fg-muted">
          {request.decidedBy ? `Por ${request.decidedBy.displayName}` : ''}
          {request.decidedAt ? ` em ${formatDateTime(request.decidedAt)}` : ''}
          {request.decisionNote ? ` · ${request.decisionNote}` : ''}
        </p>
      )}
      {needsRefundReceipt && canAttachRefund ? (
        <div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              attach.mutate(
                { requestId: request.id, file },
                {
                  onSuccess: () => notify.success('Comprovante do estorno anexado'),
                  onError: (error) =>
                    notify.error('Não foi possível anexar', isApiError(error) ? error.message : undefined),
                },
              );
            }}
          />
          <Button size="sm" variant="secondary" loading={attach.isPending} onClick={() => fileRef.current?.click()}>
            Anexar comprovante do estorno
          </Button>
        </div>
      ) : null}
      {item.kind === 'CANCELLATION' && item.request.refundReceiptUrl ? (
        <a className="text-label font-semibold text-act underline" href={item.request.refundReceiptUrl} {...externalLinkProps()}>
          Ver comprovante do estorno
        </a>
      ) : null}
    </article>
  );
}

/** Aprovações de pagamento, desconto e cancelamento (Aprovacoes.dc.html). Líder só vê o próprio time (a API filtra). */
export default function ApprovalsPage() {
  const { user, roles } = useSession();
  const [tab, setTab] = useState<Tab>('PENDING');
  const [kind, setKind] = useState<KindFilter>('ALL');
  const approvals = useApprovals({ status: tab, ...(kind !== 'ALL' ? { kind } : {}) });
  const decide = useDecideApproval();
  const [target, setTarget] = useState<{ item: ApprovalItem; approve: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = approvals.data?.items ?? [];
  const pendingCount = approvals.data?.pendingCount ?? 0;

  const submit = (note: string) => {
    if (!target) return;
    setError(null);
    decide.mutate(
      { item: target.item, decision: { approve: target.approve, ...(note ? { note } : {}) } },
      {
        onSuccess: () => {
          notify.success(target.approve ? 'Aprovado' : 'Recusado', `Pedido ${target.item.order.number}`);
          setTarget(null);
        },
        onError: (cause) => {
          const message = isApiError(cause) ? cause.message : 'Não foi possível registrar a decisão.';
          setError(message);
          // Já decidido por outra pessoa: a lista se atualiza e o cartão some.
          if (isApiError(cause) && cause.code === 'APPROVAL_ALREADY_DECIDED') setTarget(null);
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1.5">
        <h1 className="text-h1 text-fg">Aprovações</h1>
        <p className="text-body text-fg-muted">
          {approvals.data
            ? (approvals.data.teamLabel ??
              (pendingCount === 1 ? '1 pedido aguardando' : `${pendingCount} pedidos aguardando`))
            : 'Pagamentos, descontos e cancelamentos'}
        </p>
      </header>

      <SegmentedControl<Tab>
        aria-label="Situação"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'PENDING', label: pendingCount > 0 ? `Pendentes (${pendingCount})` : 'Pendentes' },
          { value: 'DECIDED', label: 'Decididas' },
        ]}
      />

      <SegmentedControl<KindFilter>
        aria-label="Tipo"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'ALL', label: 'Todos' },
          { value: 'PAYMENT', label: 'Pagamento' },
          { value: 'DISCOUNT', label: 'Desconto' },
          { value: 'CANCELLATION', label: 'Cancelamento' },
        ]}
      />

      {approvals.isPending ? (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando aprovações">
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </div>
      ) : approvals.isError ? (
        <ErrorState title="Não foi possível carregar as aprovações" onRetry={() => void approvals.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<IconCheck />}
          title={tab === 'PENDING' ? 'Nada para aprovar' : 'Nenhuma decisão ainda'}
          description={
            tab === 'PENDING'
              ? 'Quando um pagamento, desconto ou cancelamento do time precisar de aprovação, aparece aqui.'
              : 'As decisões tomadas aparecem aqui.'
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => (
            <ApprovalCard
              key={`${item.kind}-${item.request.id}`}
              item={item}
              meId={user?.id ?? null}
              canAttachRefund={inGroup(roles, 'CASHIER_DESK')}
              onDecide={(selected, approve) => {
                setError(null);
                setTarget({ item: selected, approve });
              }}
            />
          ))}
        </div>
      )}

      <p className="text-label leading-normal text-fg-muted">Trocar a tag de uma venda é só com o admin.</p>

      <DecisionDialog
        key={target ? `${target.item.request.id}-${target.approve}` : 'closed'}
        open={target !== null}
        approve={target?.approve ?? true}
        summary={target ? `${describe(target.item)} · pedido ${target.item.order.number}` : ''}
        warning={
          target?.item.kind === 'CANCELLATION'
            ? 'Ao aprovar, o pedido sai da meta, do ranking e da comissão. Nada é apagado.'
            : target?.item.kind === 'PAYMENT'
              ? 'Ao aprovar, a venda entra na meta, no ranking e no vendido do vendedor.'
              : undefined
        }
        loading={decide.isPending}
        error={error}
        onSubmit={submit}
        onClose={() => setTarget(null)}
      />
    </div>
  );
}
