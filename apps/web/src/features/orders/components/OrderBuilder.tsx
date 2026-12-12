import { PAYMENT_CONDITION_LABELS, formatBRL, type OrderItemInput, type PaymentCondition, type Product } from '@credenciador/shared';
import { IconCheck, IconPlus, cn } from '@/design-system';
import { ProductMark } from '@/features/catalog/components/ProductMark';
import { seatsLabel, shortDate } from '@/features/catalog/queries';
import { unitPrice } from '../order-math';

interface OrderBuilderProps {
  products: readonly Product[];
  selection: OrderItemInput[];
  onChange: (next: OrderItemInput[]) => void;
  disabled?: boolean;
}

/** Montagem do pedido (Pedido.dc.html): produto escolhido com a condição, vagas, validade e "Outros produtos". */
export function OrderBuilder({ products, selection, onChange, disabled = false }: OrderBuilderProps) {
  const chosen = selection
    .map((item) => ({ item, product: products.find((product) => product.id === item.productId) }))
    .filter((entry): entry is { item: OrderItemInput; product: Product } => entry.product !== undefined);
  const others = products.filter((product) => !selection.some((item) => item.productId === product.id));

  const setCondition = (productId: string, condition: PaymentCondition) =>
    onChange(selection.map((item) => (item.productId === productId ? { ...item, condition } : item)));
  const remove = (productId: string) => onChange(selection.filter((item) => item.productId !== productId));
  const add = (product: Product) =>
    onChange([...selection, { productId: product.id, condition: product.installmentPriceCents !== null ? 'INSTALLMENTS' : 'CASH' }]);

  return (
    <div className="flex flex-col gap-3.5">
      {chosen.map(({ item, product }) => {
        const seats = seatsLabel(product, 'Restam ');
        const until = shortDate(product.validUntil);
        const conditions: PaymentCondition[] = ['INSTALLMENTS', 'CASH'];
        return (
          <section
            key={product.id}
            aria-label={product.name}
            className="flex flex-col gap-3.5 rounded-xl bg-surface p-4"
            style={{ border: '1.5px solid var(--act)' }}
          >
            <div className="flex items-center justify-between">
              <ProductMark name={product.name} logoKey={product.logoKey} logoUrl={product.logoUrl} logoLightUrl={product.logoLightUrl} height={38} />
              {disabled ? null : (
                <button
                  type="button"
                  onClick={() => remove(product.id)}
                  aria-label={`Remover ${product.name} do pedido`}
                  className="grid size-[26px] place-items-center rounded-full text-shadow"
                  style={{ backgroundColor: 'var(--ac)' }}
                >
                  <IconCheck size={16} strokeWidth={2.6} />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={`Condição de ${product.name}`}>
              {conditions.map((condition) => {
                const cents = unitPrice(product, condition);
                const selected = item.condition === condition;
                return (
                  <button
                    key={condition}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={disabled || cents === null}
                    onClick={() => setCondition(product.id, condition)}
                    className={cn(
                      'flex flex-col items-start gap-0.5 rounded-md p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                      selected ? 'text-shadow' : 'border border-line bg-[var(--bg,transparent)] text-fg',
                    )}
                    style={selected ? { backgroundColor: 'var(--ac)' } : undefined}
                  >
                    <span className={cn('text-caption', selected ? 'font-semibold' : 'text-fg-muted')}>
                      {PAYMENT_CONDITION_LABELS[condition]}
                    </span>
                    <span className="text-title tabular-nums" style={{ fontWeight: 800 }}>
                      {cents === null ? 'Indisponível' : formatBRL(cents)}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2 text-caption">
              {seats ? (
                <span className="rounded-full px-2.5 py-0.5 font-semibold text-fg" style={{ backgroundColor: 'var(--was)' }}>
                  {seats}
                </span>
              ) : (
                <span />
              )}
              {until ? <span className="text-fg-muted">Válido até {until}</span> : null}
            </div>
          </section>
        );
      })}

      {others.length > 0 ? (
        <div className="flex flex-col gap-3.5" aria-label="Outros produtos">
          {others.map((product) => {
            const addable = product.isAvailable && !disabled;
            const reason = !product.isActive ? 'Desativado' : (seatsLabel(product) === 'Esgotado' ? 'Esgotado' : 'Indisponível');
            return (
              <div
                key={product.id}
                className={cn('flex items-center justify-between rounded-xl border border-line bg-surface p-4', !product.isAvailable && 'opacity-60')}
              >
                <ProductMark name={product.name} logoKey={product.logoKey} logoUrl={product.logoUrl} logoLightUrl={product.logoLightUrl} height={32} />
                {product.isAvailable ? (
                  <button
                    type="button"
                    disabled={!addable}
                    onClick={() => add(product)}
                    aria-label={`Adicionar ${product.name}`}
                    className="grid size-[42px] place-items-center rounded-sm text-fg disabled:opacity-50"
                    style={{ backgroundColor: 'var(--acs)' }}
                  >
                    <IconPlus size={18} />
                  </button>
                ) : (
                  <span className="text-caption text-fg-muted">{reason}</span>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
