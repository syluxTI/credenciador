import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { customerListResponseSchema, type CustomerListItem, type TicketStatus } from '@credenciador/shared';
import { CircleCheck, TriangleAlert, UserRound, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import {
  Badge,
  DataTable,
  EmptyState,
  ErrorState,
  Pagination,
  type DataTableColumn,
} from '@/design-system';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { usePaginaFiltrada } from '@/lib/use-pagina';

const PAGE_SIZE = 20;
const ALL = 'all';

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

export interface CustomersPanelProps {
  search: string;
  status: string;
  review: string;
  importId?: string | undefined;
}

export function CustomersPanel({ search, status, review, importId }: CustomersPanelProps) {
  const navigate = useNavigate();
  const [page, setPage] = usePaginaFiltrada([search, status, review, importId].join('|'));

  const params = {
    page,
    pageSize: PAGE_SIZE,
    search: search || undefined,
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

  const filtered = Boolean(search) || status !== ALL || review !== ALL || Boolean(importId);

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

  return (
    <div className="flex flex-col gap-3">
      {query.isError && !query.data ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Participantes"
            columns={columns}
            rows={query.data?.items ?? []}
            rowKey={(c) => c.id}
            loading={query.isPending}
            onRowClick={(c) => void navigate(`/painel/participantes/${c.id}`)}
            empty={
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
            }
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
