import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  RECONCILIATION_STATUSES,
  RECONCILIATION_STATUS_LABELS,
  type PaymentListItem,
  type PaymentMethod,
  type ReconciliationStatus,
  type ReportPeriod,
} from '@credenciador/shared';
import { useEffect, useState } from 'react';
import {
  Badge,
  DataTable,
  ErrorState,
  FilterBar,
  Pagination,
  SearchField,
  Select,
  StatCard,
  type BadgeTone,
  type DataTableColumn,
} from '@/design-system';
import { formatDateTime } from '@/lib/format';
import { usePaginaFiltrada } from '@/lib/use-pagina';
import { formatBRL } from '@/features/cashier/money';
import { PaymentSheet } from './PaymentSheet';
import { usePayments } from '../queries';

const ALL = 'all';
const PAGE_SIZE = 25;
const STATUS_TONE: Record<ReconciliationStatus, BadgeTone> = {
  REGISTERED: 'warning',
  CHECKED: 'success',
  DIVERGENT: 'danger',
};

function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function PaymentsPanel({ period }: { period: ReportPeriod }) {
  const [status, setStatus] = useState<string>(ALL);
  const [method, setMethod] = useState<string>(ALL);
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const [selected, setSelected] = useState<PaymentListItem | null>(null);
  const [page, setPage] = usePaginaFiltrada([period, status, method, term].join('|'));

  const payments = usePayments({
    page,
    pageSize: PAGE_SIZE,
    period,
    ...(status !== ALL ? { reconciliation: status as ReconciliationStatus } : {}),
    ...(method !== ALL ? { method: method as PaymentMethod } : {}),
    ...(term ? { search: term } : {}),
  });

  const totals = payments.data?.totals;
  const columns: DataTableColumn<PaymentListItem>[] = [
    {
      key: 'order',
      header: 'Pedido',
      cell: (row) => (
        <span className="flex flex-col">
          <span className="font-semibold text-fg">
            {row.order.number} · {row.order.customerName}
          </span>
          <span className="text-caption text-fg-muted">Tag {row.order.sellerDisplayName ?? 'sem tag'}</span>
        </span>
      ),
    },
    {
      key: 'method',
      header: 'Forma',
      cell: (row) =>
        PAYMENT_METHOD_LABELS[row.method] +
        (row.method === 'CREDIT' && row.installments > 1 ? ` ${row.installments}x` : ''),
    },
    { key: 'amount', header: 'Valor', cell: (row) => <span className="tabular-nums">{formatBRL(row.amountCents)}</span> },
    { key: 'by', header: 'Registrado por', hideBelow: 'md', cell: (row) => row.registeredBy.displayName },
    { key: 'at', header: 'Data', hideBelow: 'lg', cell: (row) => formatDateTime(row.createdAt) },
    {
      key: 'status',
      header: 'Conferência',
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge tone={STATUS_TONE[row.reconciliation]}>{RECONCILIATION_STATUS_LABELS[row.reconciliation]}</Badge>
          {row.rejectedAt ? <Badge tone="danger">Recusado</Badge> : null}
          {row.duplicateConfirmed ? <Badge tone="warning">Duplicidade confirmada</Badge> : null}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Recebido" value={totals ? formatBRL(totals.amountCents) : '-'} loading={payments.isPending} />
        <StatCard label="A conferir" value={totals?.registeredCount ?? '-'} tone="warning" loading={payments.isPending} />
        <StatCard label="Conferidos" value={totals?.checkedCount ?? '-'} tone="success" loading={payments.isPending} />
        <StatCard label="Divergentes" value={totals?.divergentCount ?? '-'} tone="danger" loading={payments.isPending} />
        <StatCard
          label={
            totals?.balanceReceivableOrders
              ? `Saldo a receber (${totals.balanceReceivableOrders} com entrada)`
              : 'Saldo a receber (entradas)'
          }
          value={totals ? formatBRL(totals.balanceReceivableCents) : '-'}
          loading={payments.isPending}
        />
      </div>

      <FilterBar>
        <SearchField
          label="Buscar pagamento"
          placeholder="Cliente, nº do pedido ou ID da transação"
          value={search}
          onChange={setSearch}
        />
        <Select
          aria-label="Conferência"
          value={status}
          onValueChange={setStatus}
          options={[
            { value: ALL, label: 'Toda conferência' },
            ...RECONCILIATION_STATUSES.map((value) => ({ value, label: RECONCILIATION_STATUS_LABELS[value] })),
          ]}
        />
        <Select
          aria-label="Forma de pagamento"
          value={method}
          onValueChange={setMethod}
          options={[
            { value: ALL, label: 'Toda forma' },
            ...PAYMENT_METHODS.map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] })),
          ]}
        />
      </FilterBar>

      {payments.isError ? (
        <ErrorState title="Não foi possível carregar os pagamentos" onRetry={() => void payments.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Pagamentos"
            columns={columns}
            rows={payments.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={payments.isPending}
            onRowClick={setSelected}
            empty={<p className="px-4 py-10 text-center text-body text-fg-muted">Nenhum pagamento neste filtro.</p>}
          />
          {payments.data && payments.data.totalPages > 1 ? (
            <Pagination
              page={page}
              totalPages={payments.data.totalPages}
              total={payments.data.total}
              onPageChange={setPage}
            />
          ) : null}
        </>
      )}

      <PaymentSheet payment={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
