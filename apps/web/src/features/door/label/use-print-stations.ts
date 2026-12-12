import { hasAnyRole, ROLE_GROUPS, type PrintStation } from '@credenciador/shared';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/features/auth/session';
import { loadEntryPoint } from '../use-door-paths';
import { ANY_STATION, usePrintTargetSetting } from './label-config';
import { fetchStations } from './remote-api';

export const STATIONS_REFRESH_MS = 15_000;
const SEPARATOR = '|';

export function usePrintStations(enabled = true) {
  const { roles } = useSession();
  return useQuery({
    queryKey: ['print-stations'],
    queryFn: ({ signal }) => fetchStations(signal),
    enabled: enabled && hasAnyRole(roles, ROLE_GROUPS.CHECKIN),
    refetchInterval: STATIONS_REFRESH_MS,
    staleTime: 5_000,
  });
}

export interface PrintTarget {
  stationId: string | null;
  printerName: string | null;
}

export function targetValue(stationId: string, printerName: string | null = null): string {
  return printerName ? `${stationId}${SEPARATOR}${printerName}` : stationId;
}

export function parseTarget(value: string): PrintTarget {
  const at = value.indexOf(SEPARATOR);
  if (at < 0) return { stationId: value, printerName: null };
  return { stationId: value.slice(0, at), printerName: value.slice(at + 1) };
}

export function resolveTarget(stored: string | null, stations: readonly PrintStation[]): PrintTarget {
  if (stored === ANY_STATION) return { stationId: null, printerName: null };
  if (stored) {
    const parsed = parseTarget(stored);
    const station = stations.find((item) => item.id === parsed.stationId);
    if (station) {
      const printerName = parsed.printerName && station.printers.includes(parsed.printerName) ? parsed.printerName : null;
      if (!parsed.printerName || printerName) return { stationId: station.id, printerName };
    }
  }
  const entry = loadEntryPoint().trim().toLowerCase();
  if (entry) {
    const match = stations.find((station) => station.name.trim().toLowerCase() === entry);
    if (match) return { stationId: match.id, printerName: null };
  }
  return { stationId: null, printerName: null };
}

export function usePrintTarget() {
  const stations = usePrintStations();
  const [stored, setStored] = usePrintTargetSetting();
  const list = stations.data?.items ?? [];
  const target = resolveTarget(stored, list);
  return { stations: list, loading: stations.isPending, stationId: target.stationId, printerName: target.printerName, choose: setStored };
}

export const RANDOM_PRINTER_LABEL = 'Aleatória (a impressora livre imprime)';

export interface PrintOption {
  value: string;
  label: string;
}

export function printOptions(stations: readonly PrintStation[]): PrintOption[] {
  const options: PrintOption[] = [];
  const seen = new Set<string>();
  for (const station of stations) {
    const printers: (string | null)[] = station.printers.length > 0 ? station.printers : [null];
    for (const printer of printers) {
      const key = `${station.name.trim().toLowerCase()}|${printer ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ value: targetValue(station.id, printer), label: printer ? `${station.name} · ${printer}` : station.name });
    }
  }
  return options;
}
