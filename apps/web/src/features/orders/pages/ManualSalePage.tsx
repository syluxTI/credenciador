import {
  PAYMENT_CONDITION_LABELS,
  formatBRL,
  hasAnyRole,
  orderTotalCents,
  parseBRLToCents,
  ROLE_GROUPS,
  type OrderItemInput,
} from '@credenciador/shared';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  IconBack,
  InlineAlert,
  Input,
  Select,
  Skeleton,
  Switch,
} from '@/design-system';
import { useProducts } from '@/features/catalog/queries';
import { newCustomerPath } from '@/features/customers/paths';
import { OrderBuilder } from '../components/OrderBuilder';
import { unitPrice } from '../order-math';
import { orderErrorMessage, useCreateOrder, useOrderCustomer, useSellerChoices } from '../queries';

const NO_TAG = 'none';

export default function ManualSalePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const customerId = params.get('cliente');
  const customer = useOrderCustomer(customerId);
  const products = useProducts();
  const sellers = useSellerChoices(true);
  const create = useCreateOrder();

  const [picked, setPicked] = useState<OrderItemInput[]>([]);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [sellerId, setSellerId] = useState<string>(NO_TAG);
  const [includesPartner, setIncludesPartner] = useState(false);
  const [includesSecondSeat, setIncludesSecondSeat] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = products.data?.items ?? [];
  const sellerOptions = (sellers.data?.items ?? []).filter((user) =>
    hasAnyRole(user.roles, ROLE_GROUPS.SALES),
  );
  const secondSeatAvailable = picked.some(
    (item) => items.find((product) => product.id === item.productId)?.secondSeatEnabled,
  );

  const resolved = picked.map((item) => {
    const product = items.find((candidate) => candidate.id === item.productId);
    const list = product ? (unitPrice(product, item.condition) ?? 0) : 0;
    const typed = prices[item.productId];
    const negotiated = typed === undefined || typed.trim() === '' ? null : parseBRLToCents(typed);
    return {
      item,
      product,
      list,
      negotiated,
      invalid: typed !== undefined && typed.trim() !== '' && (negotiated === null || negotiated <= 0),
    };
  });
  const invalid = resolved.some((row) => row.invalid);
  const subtotal = resolved.reduce((sum, row) => sum + (row.negotiated ?? row.list), 0);
  const effectiveSecondSeat = includesSecondSeat && secondSeatAvailable;
  const total = orderTotalCents(subtotal, 0, includesPartner, effectiveSecondSeat);
  const sellerName = sellerOptions.find((user) => user.id === sellerId)?.displayName ?? null;

  const submit = async () => {
    if (!customerId) return;
    setError(null);
    try {
      const order = await create.mutateAsync({
        manual: true,
        customerId,
        sellerId: sellerId === NO_TAG ? null : sellerId,
        includesPartner,
        includesSecondSeat: effectiveSecondSeat,
        items: resolved.map((row) => ({
          productId: row.item.productId,
          condition: row.item.condition,
          ...(row.negotiated !== null && row.negotiated !== row.list
            ? { unitPriceCents: row.negotiated }
            : {}),
        })),
      });
      void navigate(`/pedidos/${order.id}`, { replace: true });
    } catch (caught) {
      setError(orderErrorMessage(caught));
    }
  };

  const header = (
    <header className="flex items-center gap-3">
      <Link
        to="/painel/vendas"
        aria-label="Voltar"
        className="grid size-11 shrink-0 place-items-center rounded-md border border-line bg-surface text-fg"
      >
        <IconBack size={22} />
      </Link>
      <div className="flex min-w-0 flex-col">
        <h1 className="text-title text-fg">Lançar venda manual</h1>
        {customer.data ? (
          <span className="truncate text-caption text-fg-muted">Venda para {customer.data.name}</span>
        ) : null}
      </div>
    </header>
  );

  if (!customerId) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        {header}
        <EmptyState
          title="Escolha o inscrito primeiro"
          description="A venda manual nasce na ficha de um participante. Busque quem já está na base ou cadastre um inscrito novo com todos os dados."
          action={
            <div className="grid gap-2">
              <Button asChild variant="primary">
                <Link to="/clientes">Buscar inscrito</Link>
              </Button>
              <Button asChild variant="secondary">
                <Link
                  to={newCustomerPath({
                    back: '/pedidos/manual',
                    next: '/pedidos/manual?cliente=:customerId',
                  })}
                  data-testid="new-customer"
                >
                  Cadastrar inscrito novo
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
      {products.isPending || customer.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando a venda manual">
          <Skeleton className="h-52 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ) : products.isError || customer.isError ? (
        <ErrorState
          title="Não foi possível carregar a venda manual"
          onRetry={() => {
            void products.refetch();
            void customer.refetch();
          }}
        />
      ) : (
        <>
          <OrderBuilder
            products={items}
            selection={picked}
            onChange={setPicked}
            disabled={create.isPending}
          />
          {resolved.length > 0 ? (
            <section
              aria-label="Valores negociados"
              className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4"
            >
              <span className="text-label font-semibold">Valores negociados</span>
              {resolved.map((row) => (
                <Field
                  key={row.item.productId}
                  label={`${row.product?.name ?? 'Produto'} ${PAYMENT_CONDITION_LABELS[row.item.condition].toLowerCase()} (R$)`}
                  hint={`Tabela ${formatBRL(row.list)}. Vazio = tabela.`}
                  error={row.invalid ? 'Informe um valor válido' : undefined}
                >
                  <Input
                    inputMode="decimal"
                    value={prices[row.item.productId] ?? ''}
                    onChange={(event) =>
                      setPrices((current) => ({ ...current, [row.item.productId]: event.target.value }))
                    }
                  />
                </Field>
              ))}
            </section>
          ) : null}
          <section
            aria-label="Tag e acréscimos"
            className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4"
          >
            <Field label="Tag do vendedor">
              <Select
                value={sellerId}
                onValueChange={setSellerId}
                options={[
                  { value: NO_TAG, label: 'Sem tag (venda sem credenciamento)' },
                  ...sellerOptions.map((user) => ({ value: user.id, label: user.displayName })),
                ]}
              />
            </Field>
            <Switch
              label="Incluir sócio (+30%)"
              checked={includesPartner}
              onCheckedChange={setIncludesPartner}
            />
            {secondSeatAvailable ? (
              <Switch
                label="Incluir segunda cadeira (+50%)"
                checked={includesSecondSeat}
                onCheckedChange={setIncludesSecondSeat}
              />
            ) : null}
          </section>
        </>
      )}

      {error ? (
        <InlineAlert tone="danger" title="Não foi possível lançar a venda">
          {error}
        </InlineAlert>
      ) : null}

      <div className="mt-auto flex flex-col gap-3.5 rounded-xl border border-line bg-surface p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-body-lg text-fg-muted">Total da venda</span>
          <span className="text-h2 tabular-nums" style={{ fontWeight: 800 }}>
            {formatBRL(total)}
          </span>
        </div>
        <Button
          variant="primary"
          size="xl"
          fullWidth
          disabled={picked.length === 0 || invalid || products.isPending || customer.isPending}
          loading={create.isPending}
          onClick={() => setConfirming(true)}
        >
          Lançar venda
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Lançar a venda manual?"
        description={`A venda de ${formatBRL(total)} para ${customer.data?.name ?? 'este inscrito'} nasce fechada ${sellerName ? `com a tag de ${sellerName}` : 'sem tag de vendedor'}.`}
        confirmLabel="Lançar venda"
        onConfirm={submit}
      />
    </div>
  );
}
