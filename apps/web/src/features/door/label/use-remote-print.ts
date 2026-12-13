import { PRINT_JOB_PENDING_TTL_SECONDS, type PrintJob, type PrintJobKind } from '@credenciador/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError } from '@/lib/api';
import { formatTime } from '@/lib/format';
import { useSseEvent } from '@/lib/use-sse';
import { newRequestId } from '@/lib/uuid';
import { createPrintJob, fetchPrintJob } from './remote-api';

export const JOB_POLL_MS = 3000;

export type RemoteState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'job'; job: PrintJob; unconfirmed: boolean }
  | { kind: 'error'; message: string };

export type RemoteTone = 'info' | 'success' | 'danger' | 'warning';

export const EXPIRED_MESSAGE =
  'Nenhum computador pegou a etiqueta. Confira se o computador do portão está ligado com o HorsePass aberto.';
export const OFFLINE_MESSAGE = 'Nenhum computador de impressão ligado agora.';
export const UNCONFIRMED_MESSAGE = 'Enviada ao computador, sem confirmação.';

/** Texto e tom do estado do trabalho para quem pediu. */
export function describeJob(job: PrintJob, unconfirmed: boolean, timeZone?: string): { tone: RemoteTone; text: string } {
  // Com várias impressoras no computador: "Portão A · QL-820NWB 2".
  const where = job.stationName
    ? `${job.stationName}${job.printerName ? ` · ${job.printerName}` : ''}`
    : 'o computador do portão';
  switch (job.status) {
    case 'PENDING':
      return { tone: 'info', text: job.stationName ? `Na fila do ${job.stationName}` : 'Na fila do computador do portão' };
    case 'PRINTING':
      return unconfirmed
        ? { tone: 'warning', text: UNCONFIRMED_MESSAGE }
        : { tone: 'info', text: `Imprimindo no ${where}` };
    case 'PRINTED':
      return {
        tone: 'success',
        text: `Etiqueta impressa no ${where}${job.finishedAt ? ` às ${formatTime(job.finishedAt, timeZone)}` : ''}`,
      };
    case 'FAILED':
      return { tone: 'danger', text: `A etiqueta não saiu no ${where}: ${job.error ?? 'falha na impressão'}` };
    case 'EXPIRED':
      return { tone: 'danger', text: EXPIRED_MESSAGE };
  }
}

const isFinal = (job: PrintJob) => job.status === 'PRINTED' || job.status === 'FAILED' || job.status === 'EXPIRED';
/** Ordem do ciclo: resposta atrasada (consulta x SSE) nunca faz o estado voltar (ex.: PRINTING → PENDING). */
const STATUS_RANK: Record<PrintJob['status'], number> = { PENDING: 0, PRINTING: 1, PRINTED: 2, FAILED: 2, EXPIRED: 2 };

export interface UseRemotePrint {
  state: RemoteState;
  busy: boolean;
  send: (options: { kind: PrintJobKind; stationId: string | null; printerName?: string | null; validationId?: string }) => Promise<void>;
}

/**
 * Manda a etiqueta para um computador do portão e acompanha: SSE `etiqueta:status` + consulta a cada ~3 s enquanto
 * o trabalho está na fila ou imprimindo (até o prazo). Um clientRequestId novo por ação do operador.
 */
export function useRemotePrint(ticketId: string): UseRemotePrint {
  const [state, setState] = useState<RemoteState>({ kind: 'idle' });
  const sending = useRef(false);
  // Prazo contado no relógio deste aparelho (o createdAt do servidor pode divergir do relógio do celular).
  const sentAt = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const job = state.kind === 'job' ? state.job : null;
  const jobId = job?.id ?? null;
  const active = job !== null && !isFinal(job);

  const apply = useCallback((next: PrintJob) => {
    if (!alive.current) return;
    setState((current) => {
      if (current.kind !== 'job' || current.job.id !== next.id) return current;
      if (STATUS_RANK[next.status] < STATUS_RANK[current.job.status]) return current;
      return { kind: 'job', job: next, unconfirmed: current.unconfirmed };
    });
  }, []);

  useSseEvent('etiqueta:status', (payload) => {
    if (payload.job.id === jobId) apply(payload.job);
  });

  useEffect(() => {
    if (!active || !jobId || !job) return;
    const deadline = sentAt.current + PRINT_JOB_PENDING_TTL_SECONDS * 1000;
    const timer = setInterval(() => {
      const late = Date.now() > deadline;
      // PRINTING depois do prazo: sem confirmação (a consulta ainda pode trazer o resultado)
      if (late && job.status === 'PRINTING') {
        setState((current) =>
          current.kind === 'job' && current.job.id === jobId && !current.unconfirmed ? { ...current, unconfirmed: true } : current,
        );
      }
      // PENDING: a consulta expira o trabalho no servidor; segue até a resposta mudar (margem de 30 s)
      if (Date.now() > deadline + 30_000) {
        clearInterval(timer);
        return;
      }
      void fetchPrintJob(jobId)
        .then(apply)
        .catch(() => undefined);
    }, JOB_POLL_MS);
    return () => clearInterval(timer);
  }, [active, jobId, job, apply]);

  const send = useCallback<UseRemotePrint['send']>(
    async ({ kind, stationId, printerName, validationId }) => {
      if (sending.current) return;
      sending.current = true;
      setState({ kind: 'sending' });
      try {
        const created = await createPrintJob({
          ticketId,
          stationId,
          printerName,
          kind,
          validationId,
          clientRequestId: newRequestId(),
        });
        sentAt.current = Date.now();
        if (alive.current) setState({ kind: 'job', job: created, unconfirmed: false });
      } catch (error) {
        const message =
          isApiError(error) && error.code === 'PRINT_STATION_OFFLINE'
            ? OFFLINE_MESSAGE
            : isApiError(error) && error.status === 409
              ? error.message
              : 'Não foi possível enviar a etiqueta. Tente "Reimprimir etiqueta".';
        if (alive.current) setState({ kind: 'error', message });
      } finally {
        sending.current = false;
      }
    },
    [ticketId],
  );

  return { state, busy: state.kind === 'sending' || (active && !(state.kind === 'job' && state.unconfirmed)), send };
}
