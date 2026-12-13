import { type ApprovalItem } from '@credenciador/shared';
import { useState } from 'react';
import { Button, ErrorState, notify, Skeleton } from '@/design-system';
import { useSession } from '@/features/auth/session';
import { isApiError } from '@/lib/api';
import { formatBRL } from '@/features/cashier/money';
import { DecisionDialog } from './DecisionDialog';
import { useApprovals, useDecideApproval } from '../queries';

const TIPO: Record<ApprovalItem['kind'], string> = {
  DISCOUNT: 'Desconto',
  PAYMENT: 'Pagamento',
  CANCELLATION: 'Cancelamento',
};

/** Uma linha de resumo por pendência: o que é, de quem, e quanto. */
function resumo(item: ApprovalItem): string {
  if (item.kind === 'DISCOUNT') {
    return `${(item.request.percentBps / 100).toLocaleString('pt-BR')}% · de ${formatBRL(item.request.fromCents)} para ${formatBRL(item.request.toCents)}`;
  }
  if (item.kind === 'PAYMENT') return formatBRL(item.request.amountCents);
  return item.request.refundCents ? `estorno de ${formatBRL(item.request.refundCents)}` : 'sem estorno';
}

/**
 * Aprovações dentro de Vendas, no essencial: só o que está pendente, uma linha por pedido,
 * com Recusar e Aprovar ao lado. Filtros, histórico e comprovantes ficam de fora de propósito —
 * quem decide aqui já está olhando o relatório de vendas.
 */
export function ApprovalsInline() {
  const { user } = useSession();
  const approvals = useApprovals({ status: 'PENDING' });
  const decide = useDecideApproval();
  const [target, setTarget] = useState<{ item: ApprovalItem; approve: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = approvals.data?.items ?? [];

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
          setError(isApiError(cause) ? cause.message : 'Não foi possível registrar a decisão.');
          if (isApiError(cause) && cause.code === 'APPROVAL_ALREADY_DECIDED') setTarget(null);
        },
      },
    );
  };

  if (approvals.isPending) return <Skeleton className="h-10 w-full" aria-label="Carregando aprovações" />;
  if (approvals.isError) return <ErrorState onRetry={() => void approvals.refetch()} />;
  if (items.length === 0) return <p className="text-body text-fg-muted">Nada aguardando aprovação.</p>;

  return (
    <>
      <ul className="flex flex-col">
        {items.map((item) => {
          const meu = item.request.requestedBy.id === user?.id;
          return (
            <li
              key={`${item.kind}-${item.request.id}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-2.5 first:border-t-0"
            >
              <span className="min-w-0 flex-1">
                <span className="text-body text-fg">
                  {TIPO[item.kind]} · pedido {item.order.number}
                </span>
                <span className="block truncate text-caption text-fg-muted">
                  {resumo(item)} · {item.order.customerName} · pedido por {item.request.requestedBy.displayName}
                </span>
              </span>
              {meu ? (
                <span className="shrink-0 text-caption text-fg-muted">Outra pessoa precisa decidir</span>
              ) : (
                <span className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setError(null);
                      setTarget({ item, approve: false });
                    }}
                  >
                    Recusar
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setError(null);
                      setTarget({ item, approve: true });
                    }}
                  >
                    Aprovar
                  </Button>
                </span>
              )}
            </li>
          );
        })}
      </ul>

      <DecisionDialog
        key={target ? `${target.item.request.id}-${String(target.approve)}` : 'closed'}
        open={target !== null}
        approve={target?.approve ?? true}
        summary={target ? `${TIPO[target.item.kind]} · pedido ${target.item.order.number} · ${resumo(target.item)}` : ''}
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
    </>
  );
}
