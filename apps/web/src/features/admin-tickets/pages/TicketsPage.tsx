import { EMPTY_VALUE } from '@/lib/format';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ticketCategoryListResponseSchema,
  ticketListResponseSchema,
  type TicketListItem,
  type TicketSource,
  type TicketStatus,
} from '@credenciador/shared';
import { Ticket as TicketIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Badge,
  DataTable,
  EmptyState,
  ErrorState,
  Button,
  FilterBar,
  PageHeader,
  Pagination,
  SearchField,
  Select,
  StatusBadge,
  type DataTableColumn,
} from '@/design-system';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { formatDay, ORIGIN_LABELS, SOURCE_LABELS } from '../labels';
import { useDebouncedValue } from '../use-debounced-value';

const PAGE_SIZE = 20;
const ALL = 'all';

const STATUS_OPTIONS = [
  { value: ALL, label: 'Todas as situações' },
  { value: 'PENDING', label: 'Pendente' },
  { value: 'VALIDATED', label: 'Validado' },
  { value: 'REVOKED', label: 'Não autorizado' },
];
const SOURCE_OPTIONS = [
  { value: ALL, label: 'Todas as origens' },
  { value: 'SPREADSHEET', label: 'Planilha' },
  { value: 'EDUZZ', label: 'Eduzz' },
];
const DIGITAL_OPTIONS = [
  { value: ALL, label: 'Digital: todos' },
  { value: 'true', label: 'Com ingresso digital' },
  { value: 'false', label: 'Sem ingresso digital' },
];

export default function TicketsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const importId = searchParams.get('importId') ?? undefined;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(ALL);
  const [source, setSource] = useState(ALL);
  const [category, setCategory] = useState(ALL);
  const [digital, setDigital] = useState(ALL);
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search.trim());

  const event = useQuery({
    queryKey: queryKeys.events.current(),
    queryFn: ({ signal }) => apiFetch<{ id: string }>('/events/current', { signal }),
  });
  const eventId = event.data?.id;
  const categories = useQuery({
    queryKey: queryKeys.events.categories(eventId ?? ''),
    queryFn: ({ signal }) =>
      apiFetch(`/events/${eventId}/categories`, { schema: ticketCategoryListResponseSchema, signal }),
    enabled: Boolean(eventId),
  });

  const params = {
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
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

  const filtered = Boolean(debouncedSearch) || [status, source, category, digital].some((v) => v !== ALL) || Boolean(importId);
  const open = (t: TicketListItem) => void navigate(`/painel/ingressos/${t.id}`);
  const reset = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPage(1);
  };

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
    { key: 'source', header: 'Origem', cell: (t) => `${SOURCE_LABELS[t.source]} · ${ORIGIN_LABELS[t.origin]}`, hideBelow: 'lg' },
    {
      key: 'digital',
      header: 'Digital',
      cell: (t) => (t.digitalIssuedAt ? <Badge tone="success">Emitido</Badge> : <Badge tone="neutral">Não emitido</Badge>),
      hideBelow: 'lg',
    },
    {
      key: 'checkinDays',
      header: 'Check-ins',
      cell: (t) =>
        t.checkinDays.length > 0 ? t.checkinDays.map((day) => formatDay(day)).join(' · ') : EMPTY_VALUE,
      hideBelow: 'md',
    },
  ];

  let body;
  if (query.isError && !query.data) {
    body = <ErrorState onRetry={() => void query.refetch()} />;
  } else if (query.data && query.data.items.length === 0 && !query.isFetching) {
    body = (
      <EmptyState
        icon={<TicketIcon />}
        title={filtered ? 'Nenhum ingresso encontrado' : 'Ainda não há ingressos'}
        description={
          filtered
            ? 'Tente outro nome, documento, pedido ou código, ou limpe os filtros.'
            : 'Os ingressos aparecem aqui depois que você importa uma planilha.'
        }
      />
    );
  } else {
    body = (
      <>
        <DataTable
          caption="Ingressos"
          columns={columns}
          rows={query.data?.items ?? []}
          rowKey={(t) => t.id}
          loading={query.isPending}
          onRowClick={open}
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
        {query.data ? (
          <Pagination
            page={query.data.page}
            totalPages={query.data.totalPages}
            total={query.data.total}
            onPageChange={setPage}
          />
        ) : null}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Ingressos" description="Todos os ingressos do evento, com situação e origem." />
      <FilterBar>
        <SearchField
          value={search}
          onChange={reset(setSearch)}
          placeholder="Nome, documento, pedido ou código"
          label="Buscar ingressos"
          loading={query.isFetching}
        />
        <Select aria-label="Situação" value={status} onValueChange={reset(setStatus)} options={STATUS_OPTIONS} />
        <Select aria-label="Origem" value={source} onValueChange={reset(setSource)} options={SOURCE_OPTIONS} />
        <Select
          aria-label="Categoria"
          value={category}
          onValueChange={reset(setCategory)}
          options={[
            { value: ALL, label: 'Todas as categorias' },
            ...(categories.data?.items ?? []).map((c) => ({ value: c.id, label: `${c.name} (${c.ticketCount})` })),
          ]}
        />
        <Select aria-label="Ingresso digital" value={digital} onValueChange={reset(setDigital)} options={DIGITAL_OPTIONS} />
      </FilterBar>
      {importId ? (
        <div className="flex items-center gap-2 text-label text-fg-muted">
          <Badge tone="info">Filtrando por uma importação</Badge>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.delete('importId');
                return next;
              });
              setPage(1);
            }}
          >
            Remover filtro
          </Button>
        </div>
      ) : null}
      {body}
    </div>
  );
}
