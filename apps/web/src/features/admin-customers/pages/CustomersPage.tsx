import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { customerListResponseSchema, type CustomerListItem, type TicketStatus } from '@credenciador/shared';
import { CircleCheck, Tag, TriangleAlert, UserPlus, UserRound, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  PageHeader,
  Pagination,
  SearchField,
  Select,
  type DataTableColumn,
} from '@/design-system';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { newCustomerPath } from '@/features/customers/paths';
import { useDebouncedValue } from '../use-debounced-value';

const PAGE_SIZE = 20;
const ALL = 'all';

const STATUS_OPTIONS = [
  { value: ALL, label: 'Todas as situações' },
  { value: 'PENDING', label: 'Aguardando credenciamento' },
  { value: 'VALIDATED', label: 'Credenciado' },
  { value: 'REVOKED', label: 'Sem autorização' },
];
const REVIEW_OPTIONS = [
  { value: ALL, label: 'Todos os cadastros' },
  { value: 'true', label: 'Para revisar' },
  { value: 'false', label: 'Sem pendência' },
];

function NameCell({ customer }: { customer: CustomerListItem }) {
  return customer.nameMissing ? (
    <Badge tone="warning" icon={<UserRound />}>
      {customer.name}
    </Badge>
  ) : (
    <span className="font-medium text-fg">{customer.name}</span>
  );
}

function ReviewCell({ customer }: { customer: CustomerListItem }) {
  return customer.needsReview ? (
    <Badge tone="warning" icon={<TriangleAlert />}>
      Revisar cadastro
    </Badge>
  ) : (
    <Badge tone="neutral" icon={<CircleCheck />}>
      Em dia
    </Badge>
  );
}

function Counts({ customer }: { customer: CustomerListItem }) {
  return (
    <span className="text-label text-fg-muted">
      {customer.ticketCount} {customer.ticketCount === 1 ? 'ingresso' : 'ingressos'}
      {customer.ticketCount > 0
        ? ` · ${customer.validatedCount} credenciado${customer.validatedCount === 1 ? '' : 's'}`
        : ''}
    </span>
  );
}

export default function CustomersPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const importId = searchParams.get('importId') ?? undefined;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>(ALL);
  const [review, setReview] = useState<string>(ALL);
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search.trim());

  const params = {
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    ticketStatus: status === ALL ? undefined : (status as TicketStatus),
    needsReview: review === ALL ? undefined : review === 'true',
    importId,
  };
  const query = useQuery({
    queryKey: queryKeys.customers.list(params),
    queryFn: ({ signal }) =>
      apiFetch('/customers', { query: params, schema: customerListResponseSchema, signal }),
    placeholderData: keepPreviousData,
  });

  const filtered = Boolean(debouncedSearch) || status !== ALL || review !== ALL || Boolean(importId);
  const open = (c: CustomerListItem) => void navigate(`/painel/participantes/${c.id}`);

  const columns: DataTableColumn<CustomerListItem>[] = [
    { key: 'name', header: 'Nome', cell: (c) => <NameCell customer={c} /> },
    {
      key: 'document',
      header: 'Documento',
      cell: (c) => <span className="font-mono text-label">{c.documentMasked}</span>,
    },
    { key: 'review', header: 'Cadastro', cell: (c) => <ReviewCell customer={c} />, hideBelow: 'md' },
    { key: 'tickets', header: 'Ingressos', cell: (c) => <Counts customer={c} /> },
  ];

  let body;
  if (query.isError && !query.data) {
    body = <ErrorState onRetry={() => void query.refetch()} />;
  } else if (query.data && query.data.items.length === 0 && !query.isFetching) {
    body = (
      <EmptyState
        icon={<Users />}
        title={filtered ? 'Nenhum participante encontrado' : 'Ainda não há participantes'}
        description={
          filtered
            ? 'Tente outro nome, CPF/CNPJ ou e-mail, ou limpe os filtros.'
            : 'Os participantes aparecem aqui depois que você importa a planilha de ingressos.'
        }
        action={
          filtered ? undefined : (
            <Link className="text-brand-text underline" to="/painel/importacoes/nova">
              Importar planilha
            </Link>
          )
        }
      />
    );
  } else {
    body = (
      <>
        <DataTable
          caption="Participantes"
          columns={columns}
          rows={query.data?.items ?? []}
          rowKey={(c) => c.id}
          loading={query.isPending}
          onRowClick={open}
          mobileCard={(c) => (
            <div className="flex flex-col items-start gap-1.5">
              <NameCell customer={c} />
              <span className="font-mono text-label text-fg-muted">{c.documentMasked}</span>
              <div className="flex flex-wrap items-center gap-2">
                <ReviewCell customer={c} />
                <Counts customer={c} />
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
      <PageHeader
        title="Participantes"
        description="Pessoas autorizadas a participar do evento, com ingressos por dia."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" size="md" leftIcon={<Tag aria-hidden="true" />}>
              <Link to="/painel/participantes/novo-por-area" data-testid="new-area-participant">
                Adicionar por nome e área
              </Link>
            </Button>
            <Button asChild variant="primary" size="md" leftIcon={<UserPlus aria-hidden="true" />}>
              <Link to={newCustomerPath({ back: '/painel/participantes', next: '/painel/participantes/:customerId' })} data-testid="new-customer">
                Novo participante
              </Link>
            </Button>
          </div>
        }
      />
      <FilterBar>
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Nome, CPF/CNPJ ou e-mail"
          label="Buscar participantes"
          loading={query.isFetching}
        />
        <Select
          aria-label="Situação do ingresso"
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={STATUS_OPTIONS}
        />
        <Select
          aria-label="Situação do cadastro"
          value={review}
          onValueChange={(v) => {
            setReview(v);
            setPage(1);
          }}
          options={REVIEW_OPTIONS}
        />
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
