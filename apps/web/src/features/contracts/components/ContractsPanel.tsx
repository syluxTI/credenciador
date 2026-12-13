import {
  CONTRACT_STAGE_LABELS,
  formatBRL,
  type ContractListItem,
  type ContractStage,
} from '@credenciador/shared';
import { FileSignature } from 'lucide-react';
import { useNavigate } from 'react-router';
import {
  DataTable,
  EmptyState,
  ErrorState,
  Pagination,
  StatusPill,
  cn,
  type DataTableColumn,
  type StatusPillTone,
} from '@/design-system';
import { ProductLogoMark } from '@/features/catalog/components/ProductMark';
import { formatDate } from '@/lib/format';
import { usePaginaFiltrada } from '@/lib/use-pagina';
import { useContracts } from '../queries';

const PAGE_SIZE = 25;
const ALL = 'all';

const STAGE_TONE: Record<ContractStage, StatusPillTone> = {
  AWAITING_FORM: 'wait',
  AWAITING_PAYMENT: 'wait',
  READY: 'cash',
  SIGNED: 'ok',
};

const SHORT_DATE = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Sao_Paulo',
});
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

export interface ContractsPanelProps {
  search: string;
  stage: string;
}

export function ContractsPanel({ search, stage }: ContractsPanelProps) {
  const navigate = useNavigate();
  const [page, setPage] = usePaginaFiltrada([search, stage].join('|'));

  const list = useContracts({
    page,
    pageSize: PAGE_SIZE,
    ...(stage !== ALL ? { stage: stage as ContractStage } : {}),
    ...(search ? { q: search } : {}),
  });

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
    {
      key: 'total',
      header: 'Valor',
      cell: (row) => <span className="whitespace-nowrap tabular-nums">{formatBRL(row.totalCents)}</span>,
    },
    {
      key: 'stage',
      header: 'Etapa',
      cell: (row) => <StatusPill tone={STAGE_TONE[row.stage]}>{CONTRACT_STAGE_LABELS[row.stage]}</StatusPill>,
    },
    { key: 'dates', header: 'Datas', hideBelow: 'lg', cell: (row) => <Dates row={row} /> },
  ];

  return (
    <div className="flex flex-col gap-3">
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
            onRowClick={(row) => void navigate(`/pedidos/${row.orderId}`, { state: { from: '/painel/ingressos' } })}
            empty={
              <EmptyState
                icon={<FileSignature />}
                title={search || stage !== ALL ? 'Nenhum contrato neste filtro' : 'Nenhum pedido fechado ainda'}
                description={
                  search || stage !== ALL
                    ? 'Tente outra busca ou outra etapa.'
                    : 'Os pedidos fechados aparecem aqui.'
                }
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
