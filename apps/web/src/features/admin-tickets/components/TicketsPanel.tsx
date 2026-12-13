import { EMPTY_VALUE } from '@/lib/format';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ticketListResponseSchema,
  type TicketListItem,
  type TicketSource,
  type TicketStatus,
} from '@credenciador/shared';
import { Ticket as TicketIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import {
  Badge,
  DataTable,
  EmptyState,
  ErrorState,
  Pagination,
  StatusBadge,
  type DataTableColumn,
} from '@/design-system';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { usePaginaFiltrada } from '@/lib/use-pagina';
import { formatDay, ORIGIN_LABELS, SOURCE_LABELS } from '../labels';

const PAGE_SIZE = 20;
const ALL = 'all';

export interface TicketsPanelProps {
  search: string;
  status: string;
  source: string;
  category: string;
  digital: string;
  importId?: string | undefined;
}

export function TicketsPanel({ search, status, source, category, digital, importId }: TicketsPanelProps) {
  const navigate = useNavigate();
  const [page, setPage] = usePaginaFiltrada([search, status, source, category, digital, importId].join('|'));

  const params = {
    page,
    pageSize: PAGE_SIZE,
    search: search || undefined,
    status: status === ALL ? undefined : (status as TicketStatus),
    source: source === ALL ? undefined : (source as TicketSource),
    categoryId: category === ALL ? undefined : category,
    digital: digital === ALL ? undefined : digital,
    importId,
  };
  const query = useQuery({
    queryKey: queryKeys.tickets.list(params),
    queryFn: ({ signal }) => apiFetch('/tickets', { query: params, schema: ticketListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });

  const filtered =
    Boolean(search) || [status, source, category, digital].some((v) => v !== ALL) || Boolean(importId);

  const columns: DataTableColumn<TicketListItem>[] = [
    { key: 'customer', header: 'Titular', cell: (t) => <span className="font-medium">{t.customer.name}</span> },
    {
      key: 'document',
      header: 'Documento',
      cell: (t) => <span className="font-mono text-label">{t.customer.documentMasked}</span>,
      hideBelow: 'md',
    },
    { key: 'status', header: 'Situação', cell: (t) => <StatusBadge kind="ticket" status={t.status} /> },
    { key: 'category', header: 'Categoria', cell: (t) => t.category ?? EMPTY_VALUE, hideBelow: 'lg' },
    {
      key: 'source',
      header: 'Origem',
      cell: (t) => `${SOURCE_LABELS[t.source]} · ${ORIGIN_LABELS[t.origin]}`,
      hideBelow: 'lg',
    },
    {
      key: 'digital',
      header: 'Digital',
      cell: (t) =>
        t.digitalIssuedAt ? <Badge tone="success">Emitido</Badge> : <Badge tone="neutral">Não emitido</Badge>,
      hideBelow: 'lg',
    },
    {
      key: 'checkinDays',
      header: 'Check-ins',
      cell: (t) => (t.checkinDays.length > 0 ? t.checkinDays.map((day) => formatDay(day)).join(' · ') : EMPTY_VALUE),
      hideBelow: 'md',
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      {query.isError && !query.data ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Ingressos"
            columns={columns}
            rows={query.data?.items ?? []}
            rowKey={(t) => t.id}
            loading={query.isPending}
            onRowClick={(t) => void navigate(`/painel/ingressos/${t.id}`)}
            empty={
              <EmptyState
                icon={<TicketIcon />}
                title={filtered ? 'Nenhum ingresso encontrado' : 'Ainda não há ingressos'}
                description={
                  filtered
                    ? 'Tente outro nome, documento, pedido ou código, ou limpe os filtros.'
                    : 'Os ingressos aparecem aqui depois que você importa uma planilha.'
                }
              />
            }
            mobileCard={(t) => (
              <div className="flex flex-col items-start gap-1.5">
                <span className="font-medium text-fg">{t.customer.name}</span>
                <span className="font-mono text-label text-fg-muted">{t.customer.documentMasked}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge kind="ticket" status={t.status} />
                  <span className="text-label text-fg-muted">
                    {SOURCE_LABELS[t.source]}
                    {t.category ? ` · ${t.category}` : ''}
                  </span>
                </div>
              </div>
            )}
          />
          {query.data && query.data.totalPages > 1 ? (
            <Pagination
              page={query.data.page}
              totalPages={query.data.totalPages}
              total={query.data.total}
              onPageChange={setPage}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
