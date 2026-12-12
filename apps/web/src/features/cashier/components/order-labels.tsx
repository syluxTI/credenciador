import type { OrderListItem } from '@credenciador/shared';
import { StatusPill, type StatusPillTone } from '@/design-system';
import { ProductLogoMark } from '@/features/catalog/components/ProductMark';

/** Etapa do pedido na fila do caixa. */
export function OrderStagePill({ order }: { order: Pick<OrderListItem, 'status' | 'formFilledAt'> }) {
  const filled = order.status === 'FORM_FILLED' || order.formFilledAt !== null;
  const tone: StatusPillTone = filled ? 'ok' : 'wait';
  return <StatusPill tone={tone}>{filled ? 'Formulário ok' : 'Aguardando formulário'}</StatusPill>;
}

/** Logo oficial do produto; sem logo cadastrado, o nome. */
export function ProductMark({ product }: { product: OrderListItem['products'][number] }) {
  return (
    <ProductLogoMark
      name={product.name}
      logoKey={product.logoKey}
      logoUrl={product.logoUrl}
      logoLightUrl={product.logoLightUrl}
      height={26}
      fallback={<span className="text-body font-semibold">{product.name}</span>}
    />
  );
}

/** Selo da fila do caixa: contrato com sócio (+30%). */
export function PartnerBadge({ order }: { order: Pick<OrderListItem, 'includesPartner'> }) {
  return order.includesPartner ? <StatusPill tone="neutral">Com sócio</StatusPill> : null;
}
