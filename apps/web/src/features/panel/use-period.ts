import type { ExportDataset, ReportPeriod } from '@credenciador/shared';
import { useSearchParams } from 'react-router';
import { useCurrentEvent } from '@/features/events/queries';

export const PERIODS: ReportPeriod[] = ['DAY1', 'DAY2', 'POST', 'ALL'];

/** Período escolhido (na URL, para compartilhar): padrão = dia do evento em andamento, senão consolidado. */
export function usePeriod(): { period: ReportPeriod; setPeriod: (p: ReportPeriod) => void; days: string[]; ready: boolean } {
  const [params, setParams] = useSearchParams();
  const event = useCurrentEvent();
  const raw = params.get('periodo');
  const days = event.data?.days ?? [];
  const idx = event.data?.today.dayIndex ?? null;
  const fallback: ReportPeriod = idx === 0 ? 'DAY1' : idx === 1 ? 'DAY2' : 'ALL';
  const period = (PERIODS as string[]).includes(raw ?? '') ? (raw as ReportPeriod) : fallback;
  const setPeriod = (value: ReportPeriod) => {
    const next = new URLSearchParams(params);
    next.set('periodo', value);
    setParams(next, { replace: true });
  };
  const explicit = (PERIODS as string[]).includes(raw ?? '');
  return { period, setPeriod, days, ready: explicit || !event.isPending };
}

/** Baixa o CSV pelo navegador (GET com o cookie da sessão; o servidor envia como anexo). */
export function downloadExport(dataset: ExportDataset, period: ReportPeriod): void {
  const link = document.createElement('a');
  link.href = `/api/v1/reports/export/${dataset}?period=${period}`;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export const OVERVIEW_EXPORTS: ExportDataset[] = ['sales-by-seller', 'orders', 'invoices', 'staff-access', 'active-participants', 'checkins'];
