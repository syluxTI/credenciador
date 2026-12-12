import { periodLabel, type ReportPeriod, type ExportDataset, EXPORT_DATASET_LABELS } from '@credenciador/shared';
import { downloadExport, PERIODS } from '../use-period';
import { Download } from 'lucide-react';
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/design-system';

/** Abas do protótipo: Dia 20 · Dia 21 · Pós-evento · Consolidado (sublinhado ouro na ativa). */
export function PeriodTabs({ period, onChange, days }: { period: ReportPeriod; onChange: (p: ReportPeriod) => void; days: string[] }) {
  return (
    <div role="tablist" aria-label="Período" className="flex flex-wrap gap-x-5 border-b border-line">
      {PERIODS.map((value) => {
        const active = value === period;
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(value)}
            className={cn(
              '-mb-px min-h-11 border-b-2 text-label font-semibold',
              active ? 'border-[#ffcd01] text-fg' : 'border-transparent text-fg-muted hover:text-fg',
            )}
          >
            {periodLabel(value, days)}
          </button>
        );
      })}
    </div>
  );
}

export function ExportMenu({ period, datasets }: { period: ReportPeriod; datasets: ExportDataset[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" leftIcon={<Download />}>
          Exportar
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {datasets.map((dataset) => (
          <DropdownMenuItem key={dataset} onSelect={() => downloadExport(dataset, period)}>
            {EXPORT_DATASET_LABELS[dataset]} (CSV)
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
