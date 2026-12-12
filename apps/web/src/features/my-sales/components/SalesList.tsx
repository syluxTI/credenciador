import type { OrderListItem, OrderStatus, ReportPeriod } from '@credenciador/shared';
import { formatBRL } from '@credenciador/shared';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import {
  Button,
  EmptyState,
  ErrorState,
  IconSales,
  SearchField,
  Select,
  Skeleton,
  StatusPill,
  type StatusPillTone,
} from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useSession } from '@/features/auth/session';
import { useSalesList, useSellerChoices } from '@/features/orders/queries';
import { ProductLogoMark } from '@/features/catalog/components/ProductMark';
import { CustomerDocuments } from '@/features/participants/components/CustomerDocuments';
import { formatDateTime } from '@/lib/format';

const STATUS: Record<OrderStatus, { tone: StatusPillTone; label: string }> = {
  OPEN: { tone: 'neutral', label: 'Aberto' },
  CLOSED: { tone: 'wait', label: 'Aguardando formulário' },
  FORM_FILLED: { tone: 'cash', label: 'Aguardando pagamento' },
  PAYMENT_REVIEW: { tone: 'wait', label: 'Em aprovação' },
  PAID: { tone: 'ok', label: 'Pago' },
  CONTRACT_SIGNED: { tone: 'ok', label: 'Contrato assinado' },
  CANCELED: { tone: 'neutral', label: 'Cancelado' },
};

const FILTERS: { value: OrderStatus | null; label: string }[] = [
  { value: null, label: 'Todas' },
  { value: 'CLOSED', label: 'Aguardando formulário' },
  { value: 'FORM_FILLED', label: 'Aguardando pagamento' },
  { value: 'PAYMENT_REVIEW', label: 'Em aprovação' },
  { value: 'PAID', label: 'Pagas' },
  { value: 'CONTRACT_SIGNED', label: 'Contrato assinado' },
  { value: 'CANCELED', label: 'Canceladas' },
];

const DEBOUNCE_MS = 350;
const ALL_SELLERS = 'all';
/** Limite de `q` no contrato (listOrdersQuerySchema). */
const Q_MAX = 80;

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function SaleCard({
  order,
  showSeller,
  from,
  showDocuments,
}: {
  order: OrderListItem;
  showSeller: boolean;
  from: string;
  showDocuments: boolean;
}) {
  const status = STATUS[order.status];
  const canPay = order.status === 'CLOSED' || order.status === 'FORM_FILLED';
  const when = order.closedAt ?? order.createdAt;
  return (
    <li className="rounded-2xl border border-line bg-surface">
      <Link
        to={`/pedidos/${order.id}`}
        state={{ from }}
        className="flex items-center gap-3 px-4 py-3 text-fg active:opacity-80"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="truncate text-body-lg font-bold">{order.customer.name}</span>
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill tone={status.tone}>{status.label}</StatusPill>
            <span className="truncate text-caption text-fg-muted">{order.itemsLabel}</span>
          </span>
          <span className="truncate text-caption text-fg-muted">
            Pedido {order.number} · {formatDateTime(when)}
            {showSeller ? ` · ${order.seller ? `tag ${order.seller.displayName}` : 'sem tag'}` : ''}
          </span>
        </span>
        <span className="shrink-0 text-body-lg font-extrabold tabular-nums">{formatBRL(order.totalCents)}</span>
      </Link>
      {canPay || showDocuments ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line px-4 py-2">
          {canPay ? (
            <Link
              to={`/pedidos/${order.id}/pagamento`}
              className="inline-flex min-h-11 items-center text-label font-bold"
              style={{ color: 'var(--act)' }}
            >
              Registrar pagamento
            </Link>
          ) : null}
          {showDocuments ? (
            <CustomerDocuments customerId={order.customer.id} customerName={order.customer.name} />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** Listagem paginada das vendas realizadas (GET /orders, escopo do perfil), com busca e filtro por situação. */
export function SalesList({
  period,
  heading = true,
  showDocuments = false,
}: {
  period: ReportPeriod;
  heading?: boolean;
  /** Olho por pedido para mostrar/ocultar o CPF e o CNPJ do cliente (revelação auditada). */
  showDocuments?: boolean;
}) {
  const { roles } = useSession();
  const location = useLocation();
  // Mesmo escopo da API (visibilityWhere): ADMIN e CASHIER veem todas; LEADER, o time; os demais, as próprias.
  const seesAll = roles.includes('ADMIN') || roles.includes('CASHIER');
  const isLeader = roles.includes('LEADER');
  const title = seesAll ? 'Todas as vendas' : isLeader ? 'Vendas do seu time' : 'Minhas vendas';
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [sellerId, setSellerId] = useState<string>(ALL_SELLERS);
  const canFilterSeller = seesAll || isLeader;
  const sellers = useSellerChoices(canFilterSeller);
  const q = useDebounced(term.trim().slice(0, Q_MAX).trim(), DEBOUNCE_MS);
  const list = useSalesList({ period, status, q, sellerId: sellerId === ALL_SELLERS ? null : sellerId });
  const first = list.data?.pages[0];
  const sellerOptions = (sellers.data?.items ?? []).filter((user) => user.roles.some((role) => role === 'SELLER' || role === 'LEADER' || role === 'ADMIN'));
  // Paginação por deslocamento: um pedido novo entre duas páginas repetiria o último item; mostra cada pedido uma vez.
  const items = [...new Map((list.data?.pages ?? []).flatMap((page) => page.items).map((order) => [order.id, order])).values()];
  const total = first?.total ?? 0;
  const filtered = Boolean(status || q || sellerId !== ALL_SELLERS);

  return (
    <section aria-label="Vendas realizadas" className="flex flex-col gap-3">
      {heading ? (
        <div className="flex flex-col gap-0.5">
          <h2 className="text-title text-fg">{title}</h2>
          <p className="text-caption text-fg-muted">
            {first ? `${total} ${total === 1 ? 'venda' : 'vendas'} · ${formatBRL(first.totalCents)}` : 'Vendas realizadas'}
          </p>
        </div>
      ) : null}
      {canFilterSeller ? (
        <Select
          aria-label="Vendedor"
          value={sellerId}
          onValueChange={setSellerId}
          options={[{ value: ALL_SELLERS, label: 'Todos os vendedores' }, ...sellerOptions.map((user) => ({ value: user.id, label: user.displayName }))]}
        />
      ) : null}
      <SearchField
        value={term}
        onChange={setTerm}
        placeholder="Nome, CPF ou nº do pedido"
        label="Buscar venda"
        loading={list.isFetching && !list.isPending}
      />
      <div role="group" aria-label="Situação" className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.label}
            type="button"
            aria-pressed={status === filter.value}
            onClick={() => setStatus(filter.value)}
            className={cn(
              'min-h-9 rounded-full px-3.5 text-caption font-bold active:opacity-80',
              status === filter.value ? 'bg-fg text-canvas' : 'bg-surface-muted text-fg',
            )}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {first && first.productTotals.length > 0 ? (
        <ul aria-label="Quantidade vendida por produto" className="flex flex-col gap-2">
          {first.productTotals.map((row) => (
            <li key={row.product.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-2.5">
              <ProductLogoMark
                name={row.product.name}
                logoKey={row.product.logoKey}
                logoUrl={row.product.logoUrl}
                logoLightUrl={row.product.logoLightUrl}
                height={24}
                fallback={<span className="text-body font-bold">{row.product.name}</span>}
              />
              <span className="text-body text-fg-muted">
                {row.count} {row.count === 1 ? 'vendido' : 'vendidos'} · <b className="text-fg">{formatBRL(row.totalCents)}</b>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {list.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando vendas">
          <Skeleton className="h-20 w-full rounded-2xl" />
          <Skeleton className="h-20 w-full rounded-2xl" />
        </div>
      ) : list.isError ? (
        <ErrorState title="Não foi possível carregar as vendas" onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<IconSales />}
          title={filtered ? 'Nenhuma venda encontrada' : 'Nenhuma venda neste período'}
          description={
            filtered
              ? 'Tente outra busca ou outra situação.'
              : seesAll || isLeader
                ? 'As vendas fechadas aparecem aqui.'
                : 'Feche um pedido com a sua tag para ele aparecer aqui.'
          }
        />
      ) : (
        <>
          <ul aria-label="Vendas" className="flex flex-col gap-3">
            {items.map((order) => (
              <SaleCard
                key={order.id}
                order={order}
                showSeller={isLeader || seesAll}
                from={location.pathname}
                showDocuments={showDocuments}
              />
            ))}
          </ul>
          {list.hasNextPage ? (
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              Carregar mais
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}
