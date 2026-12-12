import type { ScheduleItem, ScheduleResponse } from '@credenciador/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  BrandLogo,
  EmptyState,
  ErrorState,
  OwlTile,
  Skeleton,
  StatusPill,
  cn,
} from '@/design-system';
import { BackButton } from '@/design-system';
import { formatNumber } from '@/lib/format';
import { useSchedule } from '../api';

function ItemRow({ item }: { item: ScheduleItem }) {
  const meta = [item.speaker, item.location].filter(Boolean).join(' · ');
  return (
    <li
      aria-current={item.isNow ? 'true' : undefined}
      className={cn(
        'flex items-start gap-4 border-b border-line px-3 py-4 last:border-b-0',
        item.isNow && 'rounded-[22px] border-b-0 bg-[color-mix(in_srgb,var(--color-brand)_16%,var(--color-surface))]',
      )}
    >
      <span className="w-14 shrink-0 text-body font-extrabold text-fg-muted">{item.startTime}</span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-title text-fg', item.isHighlight && 'font-extrabold')}>{item.title}</span>
        {meta ? <span className="block text-body text-fg-muted">{meta}</span> : null}
      </span>
      {item.isNow ? <StatusPill tone="ok">Agora</StatusPill> : null}
    </li>
  );
}

function InfoBoard({ info }: { info: ScheduleResponse['info'] }) {
  const cells: Array<[string, string]> = [
    ['Local', info.venue ?? 'a confirmar'],
    ['Capacidade', info.capacity === null ? 'a confirmar' : `${formatNumber(info.capacity)} lugares`],
    ['Caixa', info.cashierLocation ?? 'a confirmar'],
    ['Ingressos', info.ticketTypes.length > 0 ? info.ticketTypes.join(', ') : 'a confirmar'],
  ];
  return (
    <dl className="mt-6 grid grid-cols-2 gap-3">
      {cells.map(([term, value]) => (
        <div key={term} className="rounded-[18px] bg-surface-muted px-4 py-3.5">
          <dt className="text-body text-fg-muted">{term}</dt>
          <dd className="text-label font-extrabold text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Loaded({ data }: { data: ScheduleResponse }) {
  const todayIndex = data.days.findIndex((day) => day.isToday);
  const [picked, setPicked] = useState<number | null>(null);
  const index = Math.min(picked ?? (todayIndex >= 0 ? todayIndex : 0), Math.max(0, data.days.length - 1));
  const day = data.days[index];

  return (
    <>
      {data.days.length > 0 ? (
        <div role="tablist" aria-label="Dia do evento" className="mb-4 flex gap-1 rounded-[22px] border border-line bg-surface-muted p-1">
          {data.days.map((d, i) => (
            <button
              key={d.date}
              type="button"
              role="tab"
              aria-selected={i === index}
              onClick={() => setPicked(i)}
              className={cn(
                'flex min-h-12 flex-1 flex-col items-center justify-center rounded-[18px] px-2 transition-colors',
                i === index ? 'bg-brand text-on-brand' : 'text-fg-muted',
              )}
            >
              <span className="text-label font-extrabold">{d.label}</span>
              <span className="text-caption">{d.weekdayLabel}</span>
            </button>
          ))}
        </div>
      ) : null}
      {!day || day.items.length === 0 ? (
        <EmptyState title="Cronograma em breve" description="Ainda não há atividades cadastradas para este dia." />
      ) : (
        <ul aria-label={`Atividades do ${day.label}`}>
          {day.items.map((item) => (
            <ItemRow key={item.id} item={item} />
          ))}
        </ul>
      )}
      <InfoBoard info={data.info} />
    </>
  );
}

export default function SchedulePage() {
  const query = useSchedule();
  return (
    <div className="flex flex-col">
      <header className="mb-5 flex items-center gap-3">
        <BackButton />
        <div className="min-w-0 flex-1">
          <h1 className="text-h2 text-fg">Cronograma</h1>
          <p className="text-body text-fg-muted">{query.data?.eventName ?? 'BRL Experience 2026'}</p>
        </div>
        <BrandLogo brand="experience" height={26} />
      </header>
      {query.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando cronograma">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : (
        <Loaded data={query.data} />
      )}
      <Link
        to="/atena"
        className="mt-6 flex min-h-16 items-center justify-center gap-3 rounded-[22px] bg-surface-muted px-4 text-title font-extrabold text-fg"
      >
        <OwlTile size="bar" bordered={false} className="!size-10 !rounded-[12px]" />
        Perguntar para a Atena
      </Link>
    </div>
  );
}
