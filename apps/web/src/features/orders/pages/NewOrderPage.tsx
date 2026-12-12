import type { NewCustomerInput, OrderItemInput } from '@credenciador/shared';
import { formatBRL } from '@credenciador/shared';
import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconBack,
  InlineAlert,
  Skeleton,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { useProducts } from '@/features/catalog/queries';
import { newCustomerPath } from '@/features/customers/paths';
import { BuyerForm } from '../components/BuyerForm';
import { DiscountSheet } from '../components/DiscountSheet';
import { OrderBuilder } from '../components/OrderBuilder';
import { selectionTotal } from '../order-math';
import { PriceLockNote } from '../components/PriceLockNote';
import {
  orderErrorMessage,
  putOrderItems,
  useCloseOrder,
  useCreateOrder,
  useDiscardOrder,
  useOrderCustomer,
} from '../queries';

/**
 * Pedido novo (Pedido.dc.html). `?cliente=<id>&produto=<id>`; `&direto=1` é a venda sem credenciamento do caixa.
 * Fechar cria o pedido e aplica a tag (a API decide o bloqueio de segundo vendedor).
 */
export default function NewOrderPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const customerId = params.get('cliente');
  const productId = params.get('produto');
  const direct = params.get('direto') === '1';

  const customer = useOrderCustomer(customerId);
  const products = useProducts();
  const create = useCreateOrder();
  const close = useCloseOrder();
  const discard = useDiscardOrder();

  const [buyer, setBuyer] = useState<NewCustomerInput | null>(null);
  const [picked, setPicked] = useState<OrderItemInput[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);
  const [discountFor, setDiscountFor] = useState<string | null>(null);
  const created = useRef<{ id: string; itemsKey: string } | null>(null);

  const items = products.data?.items ?? [];
  const initial: OrderItemInput[] = (() => {
    const product = productId ? items.find((candidate) => candidate.id === productId && candidate.isAvailable) : undefined;
    return product
      ? [{ productId: product.id, condition: product.installmentPriceCents !== null ? 'INSTALLMENTS' : 'CASH' }]
      : [];
  })();
  const selection = picked ?? initial;
  const total = selectionTotal(items, selection);
  const busy = create.isPending || close.isPending;

  /** Cria o pedido uma única vez; se a escolha mudou depois de uma falha, atualiza os itens. */
  const ensureOrder = async (): Promise<string> => {
    const key = JSON.stringify(selection);
    if (created.current) {
      if (created.current.itemsKey !== key) {
        await putOrderItems(created.current.id, selection);
        created.current.itemsKey = key;
      }
      return created.current.id;
    }
    const order = await create.mutateAsync(
      customerId ? { customerId, items: selection, direct } : { newCustomer: buyer as NewCustomerInput, items: selection, direct: true },
    );
    created.current = { id: order.id, itemsKey: key };
    return order.id;
  };

  const submit = async () => {
    setError(null);
    try {
      const id = await ensureOrder();
      // Venda sem credenciamento já nasce fechada, sem tag.
      if (!direct) await close.mutateAsync(id);
      void navigate(`/pedidos/${id}`, { replace: true });
    } catch (caught) {
      setError({ message: orderErrorMessage(caught), blocked: isApiError(caught) && caught.code === 'PRODUCT_ALREADY_CLAIMED' });
    }
  };

  const openDiscount = async () => {
    setError(null);
    try {
      setDiscountFor(await ensureOrder());
    } catch (caught) {
      setError({ message: orderErrorMessage(caught), blocked: false });
    }
  };

  const giveUp = async () => {
    if (created.current) await discard.mutateAsync(created.current.id).catch(() => undefined);
    void navigate(customerId ? `/clientes/${customerId}` : '/clientes', { replace: true });
  };

  const header = (
    <header className="flex items-center gap-3">
      <Link
        to={customerId ? `/clientes/${customerId}` : '/cardapio'}
        aria-label="Voltar"
        className="grid size-11 shrink-0 place-items-center rounded-md border border-line bg-surface text-fg"
      >
        <IconBack size={22} />
      </Link>
      <div className="flex min-w-0 flex-col">
        <h1 className="text-title text-fg">{direct ? 'Venda sem credenciamento' : 'Cardápio do evento'}</h1>
        {customer.data || buyer ? (
          <span className="truncate text-caption text-fg-muted">Pedido para {customer.data?.name ?? buyer?.name}</span>
        ) : null}
      </div>
    </header>
  );

  if (!customerId && direct && !buyer) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        {header}
        <BuyerForm onSubmit={setBuyer} />
      </div>
    );
  }

  if (!customerId && !buyer) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        {header}
        <EmptyState
          title="Escolha o cliente primeiro"
          description="O pedido sempre nasce na ficha de um participante. Busque o cliente e toque em montar pedido."
          action={
            <div className="grid gap-2">
              <Button asChild variant="primary">
                <Link to="/clientes">Buscar cliente</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link
                  to={newCustomerPath({
                    back: direct ? '/pedidos/novo?direto=1' : '/pedidos/novo',
                    next: direct ? '/pedidos/novo?cliente=:customerId&direto=1' : '/pedidos/novo?cliente=:customerId',
                  })}
                  data-testid="new-customer"
                >
                  Novo cliente
                </Link>
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-xl flex-col gap-3.5">
      {header}

      {products.isPending || (customerId !== null && customer.isPending) ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando o cardápio">
          <Skeleton className="h-52 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ) : products.isError || (customerId !== null && customer.isError) ? (
        <ErrorState
          title="Não foi possível carregar o pedido"
          onRetry={() => {
            void products.refetch();
            void customer.refetch();
          }}
        />
      ) : (
        <>
          <OrderBuilder products={items} selection={selection} onChange={setPicked} disabled={busy} />
          <PriceLockNote onRequest={direct || selection.length === 0 || busy ? undefined : () => void openDiscount()} />
        </>
      )}

      {error ? (
        <InlineAlert tone="danger" title={error.blocked ? 'Cliente já atribuído a outro vendedor' : 'Não foi possível fechar'}>
          {error.message}
          {error.blocked ? (
            <div className="mt-2">
              <Button size="sm" variant="secondary" onClick={() => void giveUp()} loading={discard.isPending}>
                Descartar este pedido
              </Button>
            </div>
          ) : null}
        </InlineAlert>
      ) : null}

      <div className="mt-auto flex flex-col gap-3.5 rounded-xl border border-line bg-surface p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-body-lg text-fg-muted">Total do pedido</span>
          <span className="text-h2 tabular-nums" style={{ fontWeight: 800 }}>
            {formatBRL(total)}
          </span>
        </div>
        <Button
          variant="primary"
          size="xl"
          fullWidth
          disabled={selection.length === 0 || products.isPending || (customerId !== null && customer.isPending)}
          loading={busy}
          onClick={() => setConfirming(true)}
        >
          {direct ? 'Registrar venda' : 'Fechar com minha tag'}
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={direct ? 'Registrar a venda sem credenciamento?' : 'Fechar o pedido com a sua tag?'}
        description={
          direct
            ? `A venda de ${formatBRL(total)}${buyer ? ` para ${buyer.name}` : ''} nasce fechada e sem tag de vendedor.`
            : `A tag de ${customer.data?.name ?? buyer?.name ?? 'este cliente'} fica com você neste produto. O valor é ${formatBRL(total)}.`
        }
        confirmLabel={direct ? 'Registrar venda' : 'Fechar pedido'}
        onConfirm={submit}
      />

      {discountFor ? (
        <DiscountSheet
          orderId={discountFor}
          subtotalCents={total}
          open
          onOpenChange={(open) => {
            if (!open) void navigate(`/pedidos/${discountFor}`, { replace: true });
          }}
        />
      ) : null}
    </div>
  );
}
