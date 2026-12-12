import type { BadgeLabel } from '@credenciador/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDateTime, formatTime } from '@/lib/format';
import { fetchBadgeLabel } from './api';
import { usePrintLabelsSetting } from './label-config';
import { useLabelPrint } from './use-label-print';
import { usePrintTarget } from './use-print-stations';
import { describeJob, useRemotePrint, type RemoteTone } from './use-remote-print';

export interface PrintNotice {
  tone: 'muted' | RemoteTone;
  text: string;
  testId: string;
}

export interface TicketPrint {
  /** local: este aparelho é computador de impressão; remote: manda para um computador do portão. */
  mode: 'local' | 'remote';
  label: BadgeLabel | null;
  notice: PrintNotice | null;
  busy: boolean;
  /** Já saiu etiqueta deste ingresso (antes ou agora): o botão vira "Reimprimir etiqueta". */
  printed: boolean;
  print: () => void;
  refresh: () => Promise<void>;
}

export interface UseTicketPrintOptions {
  timeZone: string;
  /** Primeiro check-in: imprime sozinho se a etiqueta nunca foi impressa. */
  auto: boolean;
  /** Busca a etiqueta ao montar (prévia) mesmo sem impressão automática. */
  fetchLabel?: boolean;
  /** Etiqueta já conhecida (tela do ingresso). */
  initialLabel?: BadgeLabel | null;
}

/** Impressão da etiqueta de um ingresso: local (computador de impressão) ou remota (celular), com a mesma interface. */
export function useTicketPrint(ticketId: string, options: UseTicketPrintOptions): TicketPrint {
  const { timeZone, auto, fetchLabel = false, initialLabel = null } = options;
  const [isStation] = usePrintLabelsSetting();
  const local = useLabelPrint(ticketId, { auto: auto && isStation, timeZone });
  const remote = useRemotePrint(ticketId);
  const target = usePrintTarget();
  const [remoteLabel, setRemoteLabel] = useState<BadgeLabel | null>(initialLabel);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [prevInitial, setPrevInitial] = useState(initialLabel);
  if (initialLabel !== prevInitial) {
    setPrevInitial(initialLabel);
    if (initialLabel) setRemoteLabel(initialLabel);
  }

  const refreshRemote = useCallback(async () => {
    try {
      const data = await fetchBadgeLabel(ticketId);
      if (alive.current) setRemoteLabel(data);
    } catch {
      /* a prévia fica como estava */
    }
  }, [ticketId]);

  // Prévia: local busca pelo próprio fluxo (refresh); remoto, aqui.
  const fetched = useRef(false);
  useEffect(() => {
    if (!fetchLabel || fetched.current || auto) return;
    fetched.current = true;
    void (isStation ? local.refresh() : refreshRemote());
  }, [fetchLabel, isStation, auto, local, refreshRemote]);

  // Remoto automático: etiqueta nunca impressa → manda para o computador escolhido (uma vez por ingresso).
  const autoSent = useRef<string | null>(null);
  const { send } = remote;
  const targetId = target.stationId;
  const targetPrinter = target.printerName;
  const targetLoading = target.loading;
  useEffect(() => {
    if (isStation || !auto || autoSent.current === ticketId || targetLoading) return;
    autoSent.current = ticketId;
    void (async () => {
      let data: BadgeLabel;
      try {
        data = await fetchBadgeLabel(ticketId);
      } catch {
        return;
      }
      if (alive.current) setRemoteLabel(data);
      if (data.printCount > 0) return;
      await send({ kind: 'CHECKIN', stationId: targetId, printerName: targetPrinter });
    })();
  }, [isStation, auto, ticketId, targetLoading, targetId, targetPrinter, send]);

  if (isStation) {
    const state = local.state;
    const notice: PrintNotice | null =
      state.kind === 'working'
        ? { tone: 'muted', text: 'Enviando a etiqueta…', testId: 'label-working' }
        : state.kind === 'printed'
          ? { tone: 'success', text: `Etiqueta enviada às ${formatTime(state.at, timeZone).replace(':', 'h')}.`, testId: 'label-printed' }
          : state.kind === 'already'
            ? {
                tone: 'muted',
                text: `Etiqueta já impressa${state.lastPrintedAt ? ` em ${formatDateTime(state.lastPrintedAt, timeZone)}` : ''}. Use "Reimprimir etiqueta" se precisar de outra.`,
                testId: 'label-already',
              }
            : state.kind === 'error'
              ? { tone: 'danger', text: state.message, testId: 'label-error' }
              : null;
    const label = local.label ?? initialLabel;
    return {
      mode: 'local',
      label,
      notice,
      busy: state.kind === 'working',
      printed: state.kind === 'printed' || state.kind === 'already' || (label?.printCount ?? 0) > 0,
      print: () => void local.reprint(),
      refresh: local.refresh,
    };
  }

  const state = remote.state;
  const notice: PrintNotice | null =
    state.kind === 'sending'
      ? { tone: 'muted', text: 'Enviando a etiqueta…', testId: 'label-working' }
      : state.kind === 'error'
        ? { tone: 'danger', text: state.message, testId: 'label-error' }
        : state.kind === 'job'
          ? { ...describeJob(state.job, state.unconfirmed, timeZone), testId: 'label-remote-status' }
          : null;
  const sentOk = state.kind === 'job' && (state.job.status === 'PRINTED' || state.job.status === 'PRINTING');
  return {
    mode: 'remote',
    label: remoteLabel,
    notice,
    busy: remote.busy,
    printed: sentOk || (remoteLabel?.printCount ?? 0) > 0,
    print: () => void remote.send({ kind: 'REPRINT', stationId: targetId, printerName: targetPrinter }),
    refresh: refreshRemote,
  };
}
