import { formatNumber, formatPercent } from '@/lib/format';
import { EnergyBar, ErrorState, HourBars, LivePulse, RankingRow, Skeleton } from '@/design-system';
import { useCurrentEvent } from '@/features/events/queries';
import { Indicator, Section } from '../components/blocks';
import { brl, brlShort, hourBarData, peakText } from '../helpers';
import { ExportMenu, PeriodTabs } from '../components/period';
import { OVERVIEW_EXPORTS, usePeriod } from '../use-period';
import { useOverview } from '../queries';

export default function OverviewPage() {
  const { period, setPeriod, days, ready } = usePeriod();
  const event = useCurrentEvent();
  const query = useOverview(period, ready);
  const data = query.data;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-fg">Visão geral</h1>
          <p className="flex items-center gap-2 text-body text-fg-muted">
            {event.data?.name ?? 'Evento'} · {query.isFetching ? 'atualizando...' : 'atualizado agora'}
            <LivePulse />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PeriodTabs period={period} onChange={setPeriod} days={days} />
          <ExportMenu period={period} datasets={OVERVIEW_EXPORTS} />
        </div>
      </header>

      {query.isError && !data ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Indicator label="Presentes" value={formatNumber(data.checkins.present)} hint={`de ${formatNumber(data.checkins.expected)} esperados`} />
            <Indicator
              gold
              label="Vendas pagas"
              value={brlShort(data.sales.paidCents)}
              hint={`${formatNumber(data.sales.paidItems)} ${data.sales.paidItems === 1 ? 'produto' : 'produtos'}`}
            />
            <Indicator
              label="Aguardando caixa"
              value={formatNumber(data.sales.awaitingPaymentCount)}
              hint={`${brlShort(data.sales.awaitingPaymentCents)} fechados`}
            />
            <Indicator label="Sem credenciamento" value={brlShort(data.sales.directPaidCents)} hint="vendas sem tag" />
          </div>

          <Section
            title="Meta do evento"
            aside={
              data.goal.nextMilestone
                ? `Faltam ${brlShort(data.goal.nextMilestone.remainingCents)} para ${data.goal.nextMilestone.prize}`
                : data.goal.milestones.length > 0
                  ? 'Todos os marcos atingidos'
                  : undefined
            }
          >
            <div className="rounded-2xl border border-line bg-surface p-5">
              {data.goal.milestones.length === 0 ? (
                <p className="text-body text-fg-muted">Nenhum marco cadastrado. O admin cadastra em Meta.</p>
              ) : (
                <EnergyBar
                  paid={data.goal.paidCents}
                  milestones={data.goal.milestones.map((m) => ({
                    value: m.amountCents,
                    label: m.prize,
                    reached: m.reachedAt !== null || data.goal.paidCents >= m.amountCents,
                    valueLabel: brlShort(m.amountCents),
                  }))}
                />
              )}
              <p className="mt-3 text-label text-fg-muted">Pago na meta: {brl(data.goal.paidCents)}</p>
            </div>
          </Section>

          <div className="grid gap-8 lg:grid-cols-2">
            <Section title="Chegada do público">
              {data.arrivalsByHour.length === 0 ? (
                <p className="text-body text-fg-muted">Nenhum check-in no período.</p>
              ) : (
                (() => {
                  const bars = hourBarData(data.arrivalsByHour);
                  return (
                    <HourBars values={bars.values} labels={bars.labels} {...(bars.peakIndex !== undefined ? { currentIndex: bars.peakIndex } : {})} height={160} aria-label="Chegada do público por hora" />
                  );
                })()
              )}
              <p className="text-label text-fg-muted">
                {peakText(data.peakHour)} QR {formatPercent(data.qrShare)}, manual {formatPercent(data.manualShare)}.
              </p>
            </Section>
            <Section title="Ranking">
              {data.ranking.length === 0 ? (
                <p className="text-body text-fg-muted">Ainda não há vendas pagas com tag no período.</p>
              ) : (
                <div>
                  {data.ranking.map((entry) => (
                    <RankingRow
                      key={entry.userId}
                      position={entry.position}
                      name={entry.displayName}
                      detail={`${entry.itemCount} ${entry.itemCount === 1 ? 'item' : 'itens'}`}
                      value={brl(entry.paidCents)}
                      highlight={entry.isMe}
                    />
                  ))}
                </div>
              )}
            </Section>
          </div>
        </>
      )}
    </div>
  );
}
