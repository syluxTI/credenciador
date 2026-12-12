import type { RankingSort, ReportPeriod } from '@credenciador/shared';
import { formatBRL, formatBRLCompact, periodLabel, RANKING_SORT_LABELS } from '@credenciador/shared';
import { useState } from 'react';
import { EmptyState, ErrorState, HeroValue, IconRanking, SegmentedControl, Skeleton } from '@/design-system';
import { useCurrentEvent } from '@/features/events/queries';
import { RankRow } from '@/features/goal/components/RankRow';
import { gapLabel, productsLabel } from '@/features/goal/format';
import { useRanking } from '@/features/goal/queries';

const PERIODS: ReportPeriod[] = ['DAY1', 'DAY2', 'POST', 'ALL'];

export default function RankingPage() {
  const [sort, setSort] = useState<RankingSort>('VALUE');
  const [period, setPeriod] = useState<ReportPeriod>('ALL');
  const event = useCurrentEvent();
  const ranking = useRanking(period, sort);
  const days = event.data?.days ?? [];
  const data = ranking.data;
  const leader = data?.leader ?? null;

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-baseline justify-between gap-3 pt-2">
        <h1 className="text-h1 text-fg">Ranking</h1>
        <span className="text-caption text-fg-muted">Vendas pagas · {periodLabel(period, days)}</span>
      </header>

      <SegmentedControl<RankingSort>
        aria-label="Ordenar o ranking"
        value={sort}
        onChange={setSort}
        options={[
          { value: 'VALUE', label: RANKING_SORT_LABELS.VALUE },
          { value: 'QUANTITY', label: RANKING_SORT_LABELS.QUANTITY },
        ]}
      />
      <SegmentedControl<ReportPeriod>
        aria-label="Período do ranking"
        value={period}
        onChange={setPeriod}
        options={PERIODS.map((value) => ({ value, label: periodLabel(value, days) }))}
      />

      {ranking.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando o ranking">
          <Skeleton className="h-20 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-16 w-full rounded-2xl" />
        </div>
      ) : ranking.isError ? (
        <ErrorState title="Não foi possível carregar o ranking" onRetry={() => void ranking.refetch()} />
      ) : !data || data.entries.length === 0 ? (
        <EmptyState
          icon={<IconRanking />}
          title="Ninguém vendeu ainda neste período"
          description="O ranking considera só vendas pagas. Assim que a primeira for paga, ela aparece aqui."
        />
      ) : (
        <>
          {leader ? (
            <HeroValue
              eyebrow="Líder agora"
              value={sort === 'VALUE' ? formatBRL(leader.paidCents) : productsLabel(leader.itemCount)}
              caption={
                <>
                  {leader.displayName}
                  {sort === 'VALUE' ? ` · ${productsLabel(leader.itemCount)}` : ` · ${formatBRLCompact(leader.paidCents)}`}
                  {data.gapToLeader !== null && data.gapToLeader > 0
                    ? ` · você está a ${gapLabel(data.gapToLeader, sort)}`
                    : data.me && data.me.userId === leader.userId
                      ? ' · você lidera'
                      : ''}
                </>
              }
            />
          ) : null}
          <ol aria-label="Classificação" className="flex flex-col">
            {data.entries.map((entry) => (
              <RankRow key={entry.userId} entry={entry} sort={sort} />
            ))}
          </ol>
          {data.me && !data.entries.some((entry) => entry.isMe) ? (
            <ol aria-label="Sua posição" className="flex flex-col border-t border-line pt-2">
              <RankRow entry={data.me} sort={sort} />
            </ol>
          ) : null}
        </>
      )}
    </div>
  );
}
