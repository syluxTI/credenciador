import type { OrderListItem } from '@credenciador/shared';
import { useEffect, useMemo, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import {
  Button,
  EmptyState,
  ErrorState,
  IconQr,
  IconSearch,
  notify,
  SearchField,
  Sheet,
  Skeleton,
  StatusPill,
} from '@/design-system';
import { useSession } from '@/features/auth/session';
import { newCustomerPath } from '@/features/customers/paths';
import { QrScanner } from '@/features/door/components/qr-scanner/QrScanner';
import { useCurrentEvent } from '@/features/events/queries';
import { isApiError } from '@/lib/api';
import { OrderStagePill, PartnerBadge, ProductMark } from '../components/order-labels';
import { PendingPayments } from '../components/PendingPayments';
import { formatBRL } from '../money';
import { useCashierQueue, useLookupBadge } from '../queries';

const PAGE_SIZE = 30;

function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function pendingCents(order: OrderListItem): number {
  return Math.max(0, order.totalCents - order.paidCents);
}

function SelectedOrder({ order, onRegister }: { order: OrderListItem; onRegister: () => void }) {
  return (
    <section
      aria-label={`Pedido ${order.number} selecionado`}
      className="flex flex-col gap-3 rounded-[22px] border-[1.5px] border-acc bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-label text-fg-muted">Pedido {order.number}</span>
        <span className="flex items-center gap-2">
          <PartnerBadge order={order} />
          <OrderStagePill order={order} />
        </span>
      </div>
      <p className="text-h2 text-fg">{order.customer.name}</p>
      <div className="flex items-center justify-between gap-3 text-label">
        <span className="text-fg-muted">Produto</span>
        <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
          {order.products.map((product) => (
            <ProductMark key={product.id} product={product} />
          ))}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3 text-label">
        <span className="text-fg-muted">Tag</span>
        <span className="rounded-full bg-acc-soft px-2.5 py-0.5 font-bold text-fg">
          {order.seller?.displayName ?? 'Sem tag'}
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-label text-fg-muted">{order.itemsLabel}</span>
        <span className="text-[1.625rem] font-extrabold leading-8 tabular-nums text-fg">
          {formatBRL(pendingCents(order))}
        </span>
      </div>
      {order.paidCents > 0 ? (
        <p className="text-caption text-fg-muted">
          Já pago {formatBRL(order.paidCents)} de {formatBRL(order.totalCents)}
        </p>
      ) : null}
      <Button variant="primary" size="xl" fullWidth onClick={onRegister}>
        Registrar pagamento
      </Button>
    </section>
  );
}

/** Caixa (Caixa.dc.html): busca, pedido selecionado e fila para pagar. */
export default function CashierPage() {
  const navigate = useNavigate();
  const { user } = useSession();
  const event = useCurrentEvent();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [badge, setBadge] = useState<{ customerId: string; name: string } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const lookup = useLookupBadge();

  const queue = useCashierQueue({
    pageSize: PAGE_SIZE,
    ...(q ? { q } : {}),
    ...(badge ? { customerId: badge.customerId } : {}),
  });
  const items = useMemo(() => queue.data?.items ?? [], [queue.data]);
  const selected = items.find((order) => order.id === selectedId) ?? items[0] ?? null;
  const others = selected ? items.filter((order) => order.id !== selected.id) : items;
  const filtering = q !== '' || badge !== null;

  const onBadgeRead = (payload: string) => {
    if (lookup.isPending) return;
    lookup.mutate(payload, {
      onSuccess: (participant) => {
        setBadge({ customerId: participant.customerId, name: participant.name });
        setSearch('');
        setScanning(false);
      },
      onError: (error) =>
        notify.error('Crachá não encontrado', isApiError(error) ? error.message : 'Tente ler de novo.'),
    });
  };

  const location = event.data?.cashierLocation?.trim() || 'Caixa';

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-overline uppercase text-act">Caixa</span>
          <h1 className="truncate text-h2 text-fg">{location}</h1>
        </div>
        {user ? (
          <span className="shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-caption text-fg-muted">
            {user.displayName}
          </span>
        ) : null}
      </header>

      <div className="flex items-center gap-2.5">
        <SearchField
          className="min-w-0 flex-1"
          label="Buscar pedido"
          placeholder="Nome, CPF ou nº do pedido"
          value={search}
          onChange={setSearch}
          loading={queue.isFetching && filtering}
        />
        <button
          type="button"
          aria-label="Ler QR do crachá"
          onClick={() => setScanning(true)}
          className="grid size-12 shrink-0 place-items-center rounded-2xl bg-acc text-on-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <IconQr size={24} />
        </button>
      </div>

      <Button asChild variant="secondary" size="md" leftIcon={<UserPlus aria-hidden="true" />}>
        <Link to={newCustomerPath({ back: '/caixa', next: '/pedidos/novo?cliente=:customerId&direto=1' })} data-testid="new-customer">
          Novo cliente
        </Link>
      </Button>

      {badge ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-acc-soft px-3 py-2 text-label">
          <span className="min-w-0 truncate">Crachá: {badge.name}</span>
          <Button size="sm" variant="ghost" onClick={() => setBadge(null)}>
            Limpar
          </Button>
        </div>
      ) : null}

      <PendingPayments />

      {queue.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando fila">
          <Skeleton className="h-56 w-full rounded-[22px]" />
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      ) : queue.isError ? (
        <ErrorState
          title="Não foi possível carregar a fila"
          description="Verifique a conexão. Pagamentos já feitos no aparelho continuam guardados."
          onRetry={() => void queue.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<IconSearch />}
          title={filtering ? 'Nenhum pedido encontrado' : 'Fila vazia'}
          description={
            filtering
              ? 'Confira o nome, o CPF ou o número do pedido. Só aparecem pedidos fechados e ainda não pagos.'
              : 'Quando um vendedor fechar um pedido, ele aparece aqui para registrar o pagamento.'
          }
        />
      ) : (
        <>
          {selected ? (
            <SelectedOrder order={selected} onRegister={() => void navigate(`/pedidos/${selected.id}/pagamento`)} />
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-body font-bold text-fg">Na fila para pagar</h2>
            <StatusPill tone="wait">
              {queue.data.queueCount === 1 ? '1 pedido' : `${queue.data.queueCount} pedidos`}
              {queue.data.queueCents > 0 ? ` · ${formatBRL(queue.data.queueCents)}` : ''}
            </StatusPill>
          </div>
          {others.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {others.map((order) => (
                <li key={order.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(order.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-[14px] border border-line bg-surface px-3.5 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-body font-semibold text-fg">{order.customer.name}</span>
                      <span className="truncate text-caption text-fg-muted">
                        {order.number} · {order.seller ? `tag ${order.seller.displayName}` : 'sem tag'}
                        {order.includesPartner ? ' · com sócio' : ''}
                        {order.includesSecondSeat ? ' · com 2ª cadeira' : ''}
                      </span>
                    </span>
                    <span className="shrink-0 text-body font-bold tabular-nums text-fg">
                      {formatBRL(pendingCents(order))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-label text-fg-muted">Só este pedido na fila.</p>
          )}
          {queue.data.total > items.length ? (
            <p className="text-caption text-fg-muted">
              Mostrando {items.length} de {queue.data.total}. Use a busca para achar um pedido específico.
            </p>
          ) : null}
        </>
      )}

      <div className="mt-auto pt-2">
        <Button variant="dashed" size="xl" fullWidth onClick={() => void navigate('/pedidos/novo?direto=1')}>
          + Nova venda sem credenciamento
        </Button>
      </div>

      <Sheet
        open={scanning}
        onOpenChange={setScanning}
        title="Ler QR do crachá"
        description="Aponte a câmera para o QR do crachá do participante."
      >
        {scanning ? <QrScanner onRead={onBadgeRead} paused={lookup.isPending} className="aspect-square w-full" /> : null}
      </Sheet>
    </div>
  );
}
