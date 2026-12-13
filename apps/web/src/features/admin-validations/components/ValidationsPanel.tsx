import {
  VALIDATION_METHOD_LABELS,
  VALIDATION_METHODS,
  VALIDATION_OUTCOME_LABELS,
  VALIDATION_OUTCOMES,
  type ListValidationsInput,
  type ValidationListItem,
} from '@credenciador/shared';
import { History } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  Pagination,
  SearchField,
  Select,
  StatusBadge,
  type DataTableColumn,
} from '@/design-system';
import { EMPTY_VALUE, formatDateTime } from '@/lib/format';
import { useDebounced } from '../period';
import { useStaffOptions, useValidations } from '../queries';

const ALL = 'all';
const PAGE_SIZE = 20;

export function ValidationsPanel({ timeZone, days }: { timeZone: string; days: readonly string[] }) {
  const navigate = useNavigate();
  const staff = useStaffOptions();

  const [eventDay, setEventDay] = useState(ALL);
  const [outcome, setOutcome] = useState(ALL);
  const [method, setMethod] = useState(ALL);
  const [staffId, setStaffId] = useState(ALL);
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const search = useDebounced(searchText.trim());

  const params: ListValidationsInput = {
    page,
    pageSize: PAGE_SIZE,
    ...(eventDay !== ALL ? { eventDay } : {}),
    ...(outcome !== ALL ? { outcome: outcome as ListValidationsInput['outcome'] } : {}),
    ...(method !== ALL ? { method: method as ListValidationsInput['method'] } : {}),
    ...(staffId !== ALL ? { validatedById: staffId } : {}),
    ...(search.length >= 2 ? { search } : {}),
  };
  const query = useValidations(params);
  const hasFilters = eventDay !== ALL || outcome !== ALL || method !== ALL || staffId !== ALL || searchText !== '';

  const filter = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };
  const clear = () => {
    setEventDay(ALL);
    setOutcome(ALL);
    setMethod(ALL);
    setStaffId(ALL);
    setSearchText('');
    setPage(1);
  };

  const columns: DataTableColumn<ValidationListItem>[] = [
    {
      key: 'createdAt',
      header: 'Data e hora',
      cell: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt, timeZone)}</span>,
    },
    {
      key: 'customer',
      header: 'Participante',
      cell: (r) => (
        <Link to={`/painel/participantes/${r.customer.id}`} className="font-medium text-brand-text hover:underline">
          {r.customer.name}
        </Link>
      ),
    },
    {
      key: 'document',
      header: 'Documento',
      hideBelow: 'md',
      cell: (r) => <span className="font-mono">{r.customer.documentMasked}</span>,
    },
    { key: 'day', header: 'Dia', hideBelow: 'md', cell: (r) => `${r.eventDay.slice(8, 10)}/${r.eventDay.slice(5, 7)}` },
    { key: 'point', header: 'Ponto', hideBelow: 'lg', cell: (r) => r.entryPoint ?? EMPTY_VALUE },
    { key: 'outcome', header: 'Resultado', cell: (r) => <StatusBadge kind="validation" status={r.outcome} /> },
    { key: 'method', header: 'Método', hideBelow: 'md', cell: (r) => VALIDATION_METHOD_LABELS[r.method] },
    { key: 'by', header: 'Credenciador', hideBelow: 'lg', cell: (r) => r.validatedBy.name },
    { key: 'category', header: 'Categoria', hideBelow: 'lg', cell: (r) => r.ticket.category ?? EMPTY_VALUE },
    {
      key: 'ticket',
      header: 'Ingresso',
      hideBelow: 'lg',
      cell: (r) => (
        <Link to={`/painel/ingressos/${r.ticket.id}`} className="text-brand-text hover:underline">
          Ver ingresso
        </Link>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <FilterBar>
        <SearchField
          value={searchText}
          onChange={filter(setSearchText)}
          placeholder="Nome ou documento"
          label="Buscar por nome ou documento"
          loading={query.isFetching}
        />
        <Select
          aria-label="Dia do evento"
          value={eventDay}
          onValueChange={filter(setEventDay)}
          options={[
            { value: ALL, label: 'Todos os dias' },
            ...days.map((d) => ({ value: d, label: `${d.slice(8, 10)}/${d.slice(5, 7)}` })),
          ]}
        />
        <Select
          aria-label="Resultado"
          value={outcome}
          onValueChange={filter(setOutcome)}
          options={[
            { value: ALL, label: 'Todos os resultados' },
            ...VALIDATION_OUTCOMES.map((o) => ({ value: o, label: VALIDATION_OUTCOME_LABELS[o] })),
          ]}
        />
        <Select
          aria-label="Método"
          value={method}
          onValueChange={filter(setMethod)}
          options={[
            { value: ALL, label: 'Todos os métodos' },
            ...VALIDATION_METHODS.map((m) => ({ value: m, label: VALIDATION_METHOD_LABELS[m] })),
          ]}
        />
        <Select
          aria-label="Credenciador"
          value={staffId}
          onValueChange={filter(setStaffId)}
          options={[
            { value: ALL, label: 'Todos os credenciadores' },
            ...(staff.data?.items ?? []).map((u) => ({ value: u.id, label: u.name })),
          ]}
        />
      </FilterBar>

      {query.isError && !query.data ? (
        <ErrorState
          title="Não foi possível carregar o histórico"
          description={query.error.message}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <DataTable
            caption="Histórico de credenciamentos"
            columns={columns}
            rows={query.data?.items ?? []}
            rowKey={(r) => r.id}
            loading={query.isPending}
            onRowClick={(r) => void navigate(`/painel/participantes/${r.customer.id}`)}
            empty={
              <EmptyState
                icon={<History aria-hidden="true" />}
                title={hasFilters ? 'Nenhum registro com esses filtros' : 'Nenhum credenciamento registrado'}
                description={
                  hasFilters
                    ? 'Ajuste ou limpe os filtros para ver mais resultados.'
                    : 'As validações feitas na portaria aparecem aqui.'
                }
                action={
                  hasFilters ? (
                    <Button variant="secondary" onClick={clear}>
                      Limpar filtros
                    </Button>
                  ) : undefined
                }
              />
            }
          />
          {query.data && query.data.total > 0 ? (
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
