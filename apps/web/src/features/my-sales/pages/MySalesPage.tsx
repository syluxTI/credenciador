import type { ReportPeriod } from '@credenciador/shared';
import { formatBRL, periodLabel } from '@credenciador/shared';
import { useState } from 'react';
import {
  ErrorState,
  HeroValue,
  HourBars,
  SegmentedControl,
  Skeleton,
} from '@/design-system';
import { ProductLogoMark } from '@/features/catalog/components/ProductMark';
import { useCurrentEvent } from '@/features/events/queries';
import { productsLabel } from '@/features/goal/format';
import { useMySales } from '@/features/goal/queries';
import { SalesList } from '../components/SalesList';

const PERIODS: ReportPeriod[] = ['DAY1', 'DAY2', 'POST', 'ALL'];

function tabLabel(period: ReportPeriod, days: readonly string[]): string {
  if (period === 'POST') return 'Pós';
  if (period === 'ALL') return 'Total';
  return periodLabel(period, days);
}

export default function MySalesPage() {
  const [period, setPeriod] = useState<ReportPeriod>('ALL');
  const event = useCurrentEvent();
  const sales = useMySales(period);
  const days = event.data?.days ?? [];
  const data = sales.data;
  const hasSeries = data ? data.series.some((point) => point.soldCents > 0) : false;
  const currentIndex = data ? data.series.findIndex((point) => point.isCurrent) : -1;

  return (
    <div className="flex flex-col gap-5 pb-4">
      <h1 className="pt-2 text-h1 text-fg">Vendas</h1>
      <SegmentedControl<ReportPeriod>
        aria-label="Período das vendas"
        value={period}
        onChange={setPeriod}
        options={PERIODS.map((value) => ({ value, label: tabLabel(value, days) }))}
      />

      {sales.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando suas vendas">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      ) : sales.isError ? (
        <ErrorState title="Não foi possível carregar suas vendas" onRetry={() => void sales.refetch()} />
      ) : !data ? null : (
        <>
          <HeroValue
            eyebrow="Seu total vendido"
            value={formatBRL(data.soldCents)}
            caption={
              <>
                {formatBRL(data.paidCents)} pagos · {productsLabel(data.soldItems)}
                {data.rankingPosition ? ` · ${data.rankingPosition}º no ranking` : ''}
              </>
            }
          />
          {hasSeries ? (
            <HourBars
              aria-label={data.series[0]?.hour !== null ? 'Vendas por hora' : 'Vendas por dia'}
              values={data.series.map((point) => point.soldCents)}
              labels={data.series.map((point) => point.label)}
              {...(currentIndex >= 0 ? { currentIndex } : {})}
            />
          ) : null}

          {data.products.length > 0 ? (
            <ul aria-label="Produtos vendidos" className="flex flex-col gap-3">
              {data.products.map((row) => (
                <li
                  key={row.product.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3"
                >
                  <ProductLogoMark
                    name={row.product.name}
                    logoKey={row.product.logoKey}
                    logoUrl={row.product.logoUrl}
                    logoLightUrl={row.product.logoLightUrl}
                    height={36}
                    fallback={<span className="text-body-lg font-bold">{row.product.name}</span>}
                  />
                  <span className="text-body text-fg-muted">
                    {row.count} · <b className="text-fg">{formatBRL(row.soldCents)}</b>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}

      <SalesList period={period} />
    </div>
  );
}
