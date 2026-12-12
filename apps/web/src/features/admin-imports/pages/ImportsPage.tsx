import { IMPORT_MODE_LABELS, IMPORT_STATUSES, IMPORT_STATUS_LABELS, type ImportListItem, type ImportStatus } from '@credenciador/shared';
import { FileSpreadsheet, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  FilterBar,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
} from '@/design-system';
import { useCurrentEvent } from '@/features/events/queries';
import { EMPTY_VALUE, formatDateTime, formatNumber } from '@/lib/format';
import { useImports } from '../queries';

const ALL = 'all';
const PAGE_SIZE = 20;

function Outcome({ item }: { item: ImportListItem }) {
  if (item.status === 'PROCESSING') return <span className="text-caption text-fg-muted">Processando…</span>;
  if (item.result) {
    const { createdTickets, updatedTickets, failedRows } = item.result;
    return (
      <span className="text-caption text-fg-muted">
        {formatNumber(createdTickets)} criados · {formatNumber(updatedTickets)} atualizados
        {failedRows > 0 ? ` · ${formatNumber(failedRows)} com falha` : ''}
      </span>
    );
  }
  if (item.analysis) {
    return (
      <span className="text-caption text-fg-muted">
        {formatNumber(item.analysis.newTickets)} novos · {formatNumber(item.analysis.updates)} atualizações ·{' '}
        {formatNumber(item.analysis.invalid)} inválidos
      </span>
    );
  }
  return <span className="text-fg-subtle">{EMPTY_VALUE}</span>;
}

export default function ImportsPage() {
  const navigate = useNavigate();
  const event = useCurrentEvent();
  const timeZone = event.data?.timezone ?? 'America/Sao_Paulo';
  const [status, setStatus] = useState(ALL);
  const [page, setPage] = useState(1);
  const query = useImports({ page, pageSize: PAGE_SIZE, ...(status !== ALL ? { status: status as ImportStatus } : {}) });
  const newButton = (
    <Button asChild>
      <Link to="/painel/importacoes/nova">
        <Plus aria-hidden="true" /> Nova importação
      </Link>
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Importações"
        description="Planilhas de ingressos (Eduzz) e de dados complementares (Typeform) enviadas ao sistema."
        actions={newButton}
      />
      <FilterBar>
        <Field label="Situação">
          <Select
            value={status}
            onValueChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: ALL, label: 'Todas' },
              ...IMPORT_STATUSES.map((value) => ({ value, label: IMPORT_STATUS_LABELS[value] })),
            ]}
          />
        </Field>
      </FilterBar>
      {query.isError && !query.data ? (
        <ErrorState
          title="Não foi possível carregar as importações"
          description={query.error.message}
          onRetry={() => void query.refetch()}
        />
      ) : query.data && query.data.items.length === 0 ? (
        <EmptyState
          icon={<FileSpreadsheet aria-hidden="true" />}
          title={status === ALL ? 'Nenhuma importação ainda' : 'Nenhuma importação com essa situação'}
          description="Envie a planilha com os ingressos autorizados para começar."
          action={newButton}
        />
      ) : (
        <>
          <DataTable<ImportListItem>
            caption="Importações"
            loading={query.isPending}
            rows={query.data?.items ?? []}
            rowKey={(row) => row.id}
            onRowClick={(row) => void navigate(`/painel/importacoes/${row.id}`)}
            columns={[
              {
                key: 'file',
                header: 'Arquivo',
                cell: (row) => (
                  <span className="flex flex-col">
                    <Link to={`/painel/importacoes/${row.id}`} className="font-medium text-fg underline-offset-2 hover:underline">
                      {row.fileName}
                    </Link>
                    <span className="text-caption text-fg-muted">
                      {IMPORT_MODE_LABELS[row.mode]} · {row.fileType} · {formatNumber(row.totalRows)} linhas
                    </span>
                  </span>
                ),
              },
              { key: 'status', header: 'Situação', cell: (row) => <StatusBadge kind="import" status={row.status} /> },
              { key: 'outcome', header: 'Contagens', cell: (row) => <Outcome item={row} />, hideBelow: 'md' },
              { key: 'by', header: 'Enviado por', cell: (row) => row.uploadedBy.name, hideBelow: 'lg' },
              { key: 'date', header: 'Data', cell: (row) => formatDateTime(row.createdAt, timeZone) },
            ]}
          />
          {query.data ? (
            <Pagination page={query.data.page} totalPages={query.data.totalPages} total={query.data.total} onPageChange={setPage} />
          ) : null}
        </>
      )}
    </div>
  );
}
