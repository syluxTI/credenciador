import { formatBRL, type Product } from '@credenciador/shared';
import { Link } from 'react-router';
import { useState } from 'react';
import { Button, EmptyState, ErrorState, IconBack, IconForward, IconLock, Skeleton, cn } from '@/design-system';
import { useInGroup } from '@/features/auth/roles';
import { ProductMark } from '../components/ProductMark';
import { seatsLabel, shortDate, useProducts } from '../queries';

const OVERLINE = 'text-overline uppercase';

/** Cardápio do evento (Cardapio.dc.html): preços fixos, vagas, o que entrega e atalho para montar o pedido. */
export default function CatalogPage() {
  const products = useProducts();
  const canSell = useInGroup('SALES');
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);

  const items = products.data?.items ?? [];
  // Por padrão o primeiro produto vem aberto, como no protótipo.
  const expandedId = openId === undefined ? (items[0]?.id ?? null) : openId;
  const from = shortDate(products.data?.validFrom);
  const to = shortDate(products.data?.validTo);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <header className="flex items-center gap-3">
        <Link
          to="/inicio"
          aria-label="Voltar"
          className="grid size-11 shrink-0 place-items-center rounded-md border border-line bg-surface text-fg"
        >
          <IconBack className="size-[22px]" />
        </Link>
        <div className="flex min-w-0 flex-col">
          <h1 className="text-title text-fg">Cardápio do evento</h1>
          {from && to ? <span className="text-caption text-fg-muted">Condições válidas de {from} a {to}</span> : null}
        </div>
      </header>

      {products.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando o cardápio">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ) : products.isError ? (
        <ErrorState title="Não foi possível carregar o cardápio" onRetry={() => void products.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title="Cardápio ainda vazio" description="Os produtos do evento aparecem aqui assim que forem cadastrados." />
      ) : (
        <div className="flex flex-col">
          {items.map((product) => (
            <ProductBlock
              key={product.id}
              product={product}
              expanded={expandedId === product.id}
              onToggle={() => setOpenId(expandedId === product.id ? null : product.id)}
              canSell={canSell}
            />
          ))}
        </div>
      )}

      <p className="mt-auto flex items-center justify-center gap-2 pt-4 text-center text-caption text-fg-muted">
        <IconLock className="size-4 shrink-0" />
        Preço fixo do cardápio. Qualquer desconto precisa de aprovação.
      </p>
    </div>
  );
}

function ProductBlock({
  product,
  expanded,
  onToggle,
  canSell,
}: {
  product: Product;
  expanded: boolean;
  onToggle: () => void;
  canSell: boolean;
}) {
  const seats = seatsLabel(product);
  const until = shortDate(product.validUntil);
  const panelId = `produto-${product.id}`;
  return (
    <section className="flex flex-col gap-4 border-b border-line py-4" aria-label={product.name}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex flex-col items-start gap-2">
          <ProductMark name={product.name} logoKey={product.logoKey} logoUrl={product.logoUrl} logoLightUrl={product.logoLightUrl} height={expanded ? 44 : 36} />
          {!expanded ? (
            <span className="text-caption text-fg-muted">
              {product.description ?? 'Valores e entregáveis do cardápio oficial'}
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {seats ? (
            <span
              className="rounded-full px-2.5 py-1 text-caption font-semibold text-fg"
              style={{ backgroundColor: 'var(--was)' }}
            >
              {seats}
            </span>
          ) : null}
          <IconForward className={cn('size-[22px] text-fg transition-transform', expanded && 'rotate-90')} />
        </span>
      </button>

      {expanded ? (
        <div id={panelId} className="flex flex-col gap-4">
          {product.description ? <p className="text-body text-fg-muted">{product.description}</p> : null}
          <div className="flex flex-wrap gap-x-7 gap-y-3">
            <Price label="À vista" cents={product.cashPriceCents} listCents={product.listCashPriceCents} />
            {product.installmentPriceCents !== null ? (
              <Price
                label={product.maxInstallments ? `Parcelado em até ${product.maxInstallments}x` : 'Parcelado'}
                cents={product.installmentPriceCents}
                listCents={product.listInstallmentPriceCents}
              />
            ) : null}
          </div>
          {until ? <span className="text-caption text-fg-muted">Válido até {until}</span> : null}

          {product.deliverables.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              <h2 className={OVERLINE} style={{ color: 'var(--act)' }}>
                O que entrega
              </h2>
              <ul className="flex flex-col gap-2.5">
                {product.deliverables.map((item) => (
                  <li key={item} className="flex gap-2.5 text-body leading-snug text-fg">
                    <span aria-hidden="true" style={{ color: 'var(--act)' }}>
                      ✓
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {canSell ? (
            product.isAvailable ? (
              <Button asChild variant="primary" size="lg" fullWidth>
                <Link to={`/pedidos/novo?produto=${product.id}`}>Montar pedido com {product.name}</Link>
              </Button>
            ) : (
              <Button variant="secondary" size="lg" fullWidth disabled>
                {product.isActive ? 'Indisponível no momento' : 'Produto desativado'}
              </Button>
            )
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Price({ label, cents, listCents }: { label: string; cents: number; listCents: number | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-caption text-fg-muted">{label}</span>
      <span className="text-h1 tabular-nums text-fg" style={{ fontWeight: 800 }}>
        {formatBRL(cents)}
      </span>
      {listCents !== null && listCents > cents ? (
        <span className="text-caption text-fg-subtle line-through">{formatBRL(listCents)}</span>
      ) : null}
    </div>
  );
}
