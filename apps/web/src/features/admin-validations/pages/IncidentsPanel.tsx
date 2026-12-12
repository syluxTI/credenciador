import {
  CHECKIN_INCIDENT_KINDS,
  CHECKIN_INCIDENT_KIND_LABELS,
  type CheckinIncident,
  type ListCheckinIncidentsInput,
} from '@credenciador/shared';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Badge, DataTable, EmptyState, ErrorState, Pagination, Select, type DataTableColumn } from '@/design-system';
import { EMPTY_VALUE, formatDateTime } from '@/lib/format';
import { useIncidents } from '../queries';

const ALL = 'all';
const PAGE_SIZE = 20;

/** Ocorrências do credenciamento: QR inválido, repetição no dia, fora da base e cadastro corrigido. */
export function IncidentsPanel({ timeZone, days }: { timeZone: string; days: readonly string[] }) {
  const [kind, setKind] = useState(ALL);
  const [day, setDay] = useState(ALL);
  const [page, setPage] = useState(1);
  const params: ListCheckinIncidentsInput = {
    page,
    pageSize: PAGE_SIZE,
    ...(kind !== ALL ? { kind: kind as ListCheckinIncidentsInput['kind'] } : {}),
    ...(day !== ALL ? { eventDay: day } : {}),
  };
  const query = useIncidents(params);

  const columns: DataTableColumn<CheckinIncident>[] = [
    {
      key: 'createdAt',
      header: 'Data e hora',
      cell: (i) => <span className="tabular-nums">{formatDateTime(i.createdAt, timeZone)}</span>,
    },
    {
      key: 'kind',
      header: 'Ocorrência',
      cell: (i) => (
        <Badge tone={i.kind === 'INVALID_QR' ? 'danger' : i.kind === 'DATA_CORRECTED' ? 'info' : 'warning'}>
          {CHECKIN_INCIDENT_KIND_LABELS[i.kind]}
        </Badge>
      ),
    },
    {
      key: 'person',
      header: 'Participante',
      cell: (i) =>
        i.customer ? (
          <Link to={`/painel/participantes/${i.customer.id}`} className="font-medium text-brand-text hover:underline">
            {i.customer.name}
          </Link>
        ) : (
          (i.personName ?? EMPTY_VALUE)
        ),
    },
    { key: 'day', header: 'Dia', hideBelow: 'md', cell: (i) => `${i.eventDay.slice(8, 10)}/${i.eventDay.slice(5, 7)}` },
    { key: 'point', header: 'Ponto', hideBelow: 'md', cell: (i) => i.entryPoint ?? EMPTY_VALUE },
    { key: 'by', header: 'Credenciador', hideBelow: 'lg', cell: (i) => i.reportedBy.displayName },
    { key: 'note', header: 'Observação', hideBelow: 'lg', cell: (i) => i.note ?? EMPTY_VALUE },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label="Tipo de ocorrência"
          value={kind}
          onValueChange={(value) => {
            setKind(value);
            setPage(1);
          }}
          options={[
            { value: ALL, label: 'Todas as ocorrências' },
            ...CHECKIN_INCIDENT_KINDS.map((k) => ({ value: k, label: CHECKIN_INCIDENT_KIND_LABELS[k] })),
          ]}
        />
        <Select
          aria-label="Dia do evento"
          value={day}
          onValueChange={(value) => {
            setDay(value);
            setPage(1);
          }}
          options={[
            { value: ALL, label: 'Todos os dias' },
            ...days.map((d) => ({ value: d, label: `${d.slice(8, 10)}/${d.slice(5, 7)}` })),
          ]}
        />
      </div>
      {query.isError && !query.data ? (
        <ErrorState title="Não foi possível carregar as ocorrências" onRetry={() => void query.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Ocorrências do credenciamento"
            columns={columns}
            rows={query.data?.items ?? []}
            rowKey={(i) => i.id}
            loading={query.isPending}
            empty={
              <EmptyState
                icon={<TriangleAlert aria-hidden="true" />}
                title="Nenhuma ocorrência"
                description="QR inválido, repetições no mesmo dia e pessoas fora da base aparecem aqui."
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
