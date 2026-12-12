import { Select } from '@/design-system';
import { ANY_STATION } from './label-config';
import { printOptions, RANDOM_PRINTER_LABEL, targetValue, usePrintTarget } from './use-print-stations';

export function PrintTargetPicker() {
  const { stations, stationId, printerName, choose } = usePrintTarget();
  const options = [{ value: ANY_STATION, label: RANDOM_PRINTER_LABEL }, ...printOptions(stations)];
  const current = stationId ? targetValue(stationId, printerName) : ANY_STATION;
  const value = options.some((option) => option.value === current) ? current : ANY_STATION;
  return (
    <div className="grid gap-1.5" data-testid="print-target">
      <p className="text-label font-semibold text-fg-muted">Imprimir em</p>
      <Select aria-label="Imprimir em" value={value} onValueChange={choose} options={options} />
      {stations.length === 0 ? (
        <p className="text-label text-fg-muted">Nenhuma impressora ligada agora.</p>
      ) : null}
    </div>
  );
}
