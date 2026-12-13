import {
  TICKET_ORIGIN_LABELS,
  TICKET_TIER_LABELS,
  VALIDATION_METHOD_LABELS,
} from '@credenciador/shared';
import { useSearchParams } from 'react-router';
import { formatNumber, formatPercent } from '@/lib/format';
import { ErrorState, HourBars, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from '@/design-system';
import { useCurrentEvent } from '@/features/events/queries';
import { IncidentsPanel } from '@/features/admin-validations/components/IncidentsPanel';
import { ValidationsPanel } from '@/features/admin-validations/components/ValidationsPanel';
import { Indicator, Section, StatRows } from '../components/blocks';
import { hourBarData, peakText } from '../helpers';
import { ExportMenu, PeriodTabs } from '../components/period';
import { usePeriod } from '../use-period';
import { useCheckinReport } from '../queries';

const ABAS = ['resumo', 'historico', 'ocorrencias'] as const;
type Aba = (typeof ABAS)[number];

function Resumo() {
  const { period, setPeriod, days, ready } = usePeriod();
  const query = useCheckinReport(period, ready);
  const data = query.data;
  const bars = data ? hourBarData(data.arrivalsByHour) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodTabs period={period} onChange={setPeriod} days={days} />
        <ExportMenu period={period} datasets={['checkins', 'incidents', 'active-participants', 'participants']} />
      </div>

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
            <Indicator
              gold
              label="Presentes"
              value={formatNumber(data.present)}
              hint={`de ${formatNumber(data.expected)} esperados`}
            />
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

          <Section title="Chegada do público por hora" aside={peakText(data.peakHour)}>
            {bars.values.length === 0 ? (
              <p className="text-body text-fg-muted">Nenhum check-in no período.</p>
            ) : (
              <HourBars
                values={bars.values}
                labels={bars.labels}
                {...(bars.peakIndex !== undefined ? { currentIndex: bars.peakIndex } : {})}
                height={160}
                aria-label="Chegada do público por hora"
              />
            )}
          </Section>

          <div className="grid gap-6 lg:grid-cols-3">
            <Section title="Por credenciador">
              <StatRows rows={data.byCredentialer.map((r) => ({ label: r.displayName, value: formatNumber(r.count) }))} />
            </Section>
            <Section title="QR x manual">
              <StatRows
                rows={data.byMethod.map((r) => ({ label: VALIDATION_METHOD_LABELS[r.method], value: formatNumber(r.count) }))}
              />
            </Section>
            <Section title="Por ponto de entrada">
              <StatRows
                rows={data.byEntryPoint.map((r) => ({
                  label: r.entryPoint ?? 'Sem ponto informado',
                  value: formatNumber(r.count),
                }))}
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

export default function CheckinPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const abaUrl = searchParams.get('aba');
  const aba: Aba = ABAS.includes(abaUrl as Aba) ? (abaUrl as Aba) : 'resumo';
  const event = useCurrentEvent();
  const timeZone = event.data?.timezone ?? 'America/Sao_Paulo';
  const days = event.data?.days ?? [];

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1 font-bold text-fg">Credenciamento</h1>
        <p className="text-body text-fg-muted">
          Presentes, chegada e no-show, o histórico de check-ins e as ocorrências da porta.
        </p>
      </header>

      <Tabs
        value={aba}
        onValueChange={(valor) =>
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              if (valor === 'resumo') next.delete('aba');
              else next.set('aba', valor);
              return next;
            },
            { replace: true },
          )
        }
      >
        <TabsList aria-label="O que mostrar">
          <TabsTrigger value="resumo">Resumo</TabsTrigger>
          <TabsTrigger value="historico">Histórico</TabsTrigger>
          <TabsTrigger value="ocorrencias">Ocorrências</TabsTrigger>
        </TabsList>
        <TabsContent value="resumo">
          <Resumo />
        </TabsContent>
        <TabsContent value="historico">
          <ValidationsPanel timeZone={timeZone} days={days} />
        </TabsContent>
        <TabsContent value="ocorrencias">
          <IncidentsPanel timeZone={timeZone} days={days} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
