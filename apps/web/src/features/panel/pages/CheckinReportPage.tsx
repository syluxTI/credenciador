import {
  CHECKIN_INCIDENT_KIND_LABELS,
  TICKET_ORIGIN_LABELS,
  TICKET_TIER_LABELS,
  VALIDATION_METHOD_LABELS,
} from '@credenciador/shared';
import { formatNumber, formatPercent } from '@/lib/format';
import { ErrorState, HourBars, Skeleton } from '@/design-system';
import { Indicator, Section, StatRows } from '../components/blocks';
import { hourBarData, peakText } from '../helpers';
import { ExportMenu, PeriodTabs } from '../components/period';
import { usePeriod } from '../use-period';
import { useCheckinReport } from '../queries';

export default function CheckinReportPage() {
  const { period, setPeriod, days, ready } = usePeriod();
  const query = useCheckinReport(period, ready);
  const data = query.data;
  const bars = data ? hourBarData(data.arrivalsByHour) : null;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-fg">Credenciamento</h1>
          <p className="text-body text-fg-muted">Presentes, chegada, credenciadores e no-show.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PeriodTabs period={period} onChange={setPeriod} days={days} />
          <ExportMenu period={period} datasets={['checkins', 'incidents', 'active-participants', 'participants']} />
        </div>
      </header>

      {query.isError && !data ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : !data || !bars ? (
        <div className="grid gap-4 sm:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Indicator gold label="Presentes" value={formatNumber(data.present)} hint={`de ${formatNumber(data.expected)} esperados`} />
            <Indicator
              label="Presença"
              value={formatPercent(data.expected > 0 ? data.present / data.expected : 0)}
              hint="dos esperados"
            />
            <Indicator
              label="Retenção entre os dias"
              value={formatNumber(data.retention.both)}
              hint={`Dia 1: ${formatNumber(data.retention.day1)} · Dia 2: ${formatNumber(data.retention.day2)}`}
            />
          </div>

          <Section title="Chegada do público por hora">
            {bars.values.length === 0 ? (
              <p className="text-body text-fg-muted">Nenhum check-in no período.</p>
            ) : (
              <HourBars values={bars.values} labels={bars.labels} {...(bars.peakIndex !== undefined ? { currentIndex: bars.peakIndex } : {})} height={160} aria-label="Chegada do público por hora" />
            )}
            <p className="text-label text-fg-muted">{peakText(data.peakHour)}</p>
          </Section>

          <div className="grid gap-8 lg:grid-cols-2">
            <Section title="Por credenciador">
              <StatRows rows={data.byCredentialer.map((r) => ({ label: r.displayName, value: formatNumber(r.count) }))} />
            </Section>
            <Section title="QR x manual">
              <StatRows rows={data.byMethod.map((r) => ({ label: VALIDATION_METHOD_LABELS[r.method], value: formatNumber(r.count) }))} />
            </Section>
            <Section title="Por ponto de entrada">
              <StatRows rows={data.byEntryPoint.map((r) => ({ label: r.entryPoint ?? 'Sem ponto informado', value: formatNumber(r.count) }))} />
            </Section>
            <Section title="Ocorrências">
              <StatRows
                empty="Nenhuma ocorrência no período."
                rows={data.incidents.map((r) => ({ label: CHECKIN_INCIDENT_KIND_LABELS[r.kind], value: formatNumber(r.count) }))}
              />
            </Section>
          </div>

          <Section title="No-show por ingresso" aside="Esperados que não fizeram check-in no período">
            <StatRows
              rows={data.noShow.map((r) => ({
                label: r.category ?? 'Sem categoria',
                detail: `${r.tier ? `${TICKET_TIER_LABELS[r.tier]} · ` : ''}${TICKET_ORIGIN_LABELS[r.origin]}`,
                value: `${formatNumber(r.absent)} de ${formatNumber(r.expected)}`,
              }))}
            />
          </Section>
        </>
      )}
    </div>
  );
}
