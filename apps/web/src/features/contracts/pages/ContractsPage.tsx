import {
  CONTRACT_STAGES,
  CONTRACT_STAGE_LABELS,
  formatBRL,
  type ContractListItem,
  type ContractStage,
} from '@credenciador/shared';
import { Download, FileSignature } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  PageHeader,
  Pagination,
  SearchField,
  StatusPill,
  cn,
  type DataTableColumn,
  type StatusPillTone,
} from '@/design-system';
import { useDebounced } from '@/features/admin-validations/period';
import { ProductLogoMark } from '@/features/catalog/components/ProductMark';
import { downloadExport } from '@/features/panel/use-period';
import { formatDate } from '@/lib/format';
import { useContracts } from '../queries';

const PAGE_SIZE = 25;
const Q_MAX = 80;
const STAGE_TONE: Record<ContractStage, StatusPillTone> = {
  AWAITING_FORM: 'wait',
  AWAITING_PAYMENT: 'wait',
  READY: 'cash',
  SIGNED: 'ok',
};

const SHORT_DATE = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
const shortDate = (value: string): string => SHORT_DATE.format(new Date(value));

function Dates({ row }: { row: ContractListItem }) {
  const parts = [
    ['Fechado', row.closedAt],
    ['Formulário', row.formSubmittedAt],
    ['Pago', row.paidAt],
    ['Assinado', row.contractSignedAt],
  ] as const;
  return (
    <span className="flex flex-col text-caption text-fg-muted">
      {parts
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <span key={label} className="whitespace-nowrap" title={formatDate(value)}>
            {label} {value ? shortDate(value) : ''}
          </span>
        ))}
    </span>
  );
}

/** Contratos (admin): pedidos fechados com a etapa do contrato e exportação dos dados para emitir os contratos. */
export default function ContractsPage() {
  const navigate = useNavigate();
  const [stage, setStage] = useState<ContractStage | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim().slice(0, Q_MAX).trim(), 350);
  const list = useContracts({
    page,
    pageSize: PAGE_SIZE,
    ...(stage ? { stage } : {}),
    ...(term ? { q: term } : {}),
  });
  const counts = list.data?.counts;
  const totalAll = counts ? CONTRACT_STAGES.reduce((sum, key) => sum + (counts[key] ?? 0), 0) : null;

  const tabs: { value: ContractStage | null; label: string; count: number | null }[] = [
    { value: null, label: 'Todos', count: totalAll },
    ...CONTRACT_STAGES.map((value) => ({ value, label: CONTRACT_STAGE_LABELS[value], count: counts?.[value] ?? null })),
  ];

  const columns: DataTableColumn<ContractListItem>[] = [
    {
      key: 'order',
      header: 'Pedido',
      cell: (row) => (
        <span className="flex flex-col">
          <span className="font-semibold text-fg">Pedido {row.orderNumber}</span>
          <span className="text-caption text-fg-muted">{row.customerName}</span>
        </span>
      ),
    },
    {
      key: 'company',
      header: 'Empresa e quem assina',
      cell: (row) => (
        <span className="flex flex-col">
          <span className={cn('text-body', row.companyLegalName ? 'text-fg' : 'text-fg-muted')}>
            {row.companyLegalName ?? (row.formSubmittedAt ? 'Sem razão social' : 'Formulário pendente')}
          </span>
          <span className="text-caption text-fg-muted">
            {row.representativeName ? `Assina: ${row.representativeName}` : ''}
            {row.includesPartner ? `${row.representativeName ? ' · ' : ''}com sócio` : ''}
          </span>
        </span>
      ),
    },
    {
      key: 'products',
      header: 'Produtos',
      hideBelow: 'md',
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          {row.products.map((product) => (
            <ProductLogoMark
              key={product.id}
              name={product.name}
              logoKey={product.logoKey}
              logoUrl={product.logoUrl}
              logoLightUrl={product.logoLightUrl}
              height={20}
              fallback={<span className="text-caption font-semibold">{product.name}</span>}
            />
          ))}
        </span>
      ),
    },
    { key: 'total', header: 'Valor', cell: (row) => <span className="whitespace-nowrap tabular-nums">{formatBRL(row.totalCents)}</span> },
    {
      key: 'stage',
      header: 'Etapa',
      cell: (row) => <StatusPill tone={STAGE_TONE[row.stage]}>{CONTRACT_STAGE_LABELS[row.stage]}</StatusPill>,
    },
    { key: 'dates', header: 'Datas', hideBelow: 'lg', cell: (row) => <Dates row={row} /> },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Contratos"
        description="Pedidos fechados e a etapa do contrato de cada um. A planilha traz CNPJ e CPFs completos para emitir os contratos."
        actions={
          <Button variant="secondary" leftIcon={<Download />} onClick={() => downloadExport('contract-data', 'ALL')}>
            Exportar dados de contrato
          </Button>
        }
      />

      <div role="tablist" aria-label="Etapa do contrato" className="flex flex-wrap gap-x-5 border-b border-line">
        {tabs.map((tab) => {
          const active = tab.value === stage;
          return (
            <button
              key={tab.label}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setStage(tab.value);
                setPage(1);
              }}
              className={cn(
                '-mb-px min-h-11 border-b-2 text-label font-semibold',
                active ? 'border-[#ffcd01] text-fg' : 'border-transparent text-fg-muted hover:text-fg',
              )}
            >
              {tab.label}
              {tab.count !== null ? <span className="ml-1.5 tabular-nums text-fg-muted">{tab.count}</span> : null}
            </button>
          );
        })}
      </div>

      <FilterBar>
        <SearchField
          label="Buscar contrato"
          placeholder="Nº do pedido, cliente ou razão social"
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
        />
      </FilterBar>

      {list.isError ? (
        <ErrorState title="Não foi possível carregar os contratos" onRetry={() => void list.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Contratos"
            columns={columns}
            rows={list.data?.items ?? []}
            rowKey={(row) => row.orderId}
            loading={list.isPending}
            onRowClick={(row) => void navigate(`/pedidos/${row.orderId}`, { state: { from: '/painel/contratos' } })}
            empty={
              <EmptyState
                icon={<FileSignature />}
                title={term || stage ? 'Nenhum contrato neste filtro' : 'Nenhum pedido fechado ainda'}
                description={term || stage ? 'Tente outra busca ou outra etapa.' : 'Os pedidos fechados aparecem aqui.'}
              />
            }
          />
          {list.data && list.data.totalPages > 1 ? (
            <Pagination page={page} totalPages={list.data.totalPages} total={list.data.total} onPageChange={setPage} />
          ) : null}
        </>
      )}
    </div>
  );
}
