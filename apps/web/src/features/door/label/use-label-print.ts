import type { BadgeLabel } from '@credenciador/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime } from '@/lib/format';
import { fetchBadgeLabel, recordPrints, type PrintKind } from './api';
import { setLastPrint } from './label-config';
import { PoolError, printOnThisComputer } from './printer-pool';

export type LabelState =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'printed'; at: string }
  /** Já tinha etiqueta (ex.: impressa em lote): não imprime sozinho. */
  | { kind: 'already'; lastPrintedAt: string | null }
  | { kind: 'error'; message: string };

export interface UseLabelPrint {
  state: LabelState;
  label: BadgeLabel | null;
  /** Imprime de novo (REPRINT). */
  reprint: () => Promise<void>;
  /** Busca de novo os dados da etiqueta (ex.: depois de corrigir o cadastro), sem imprimir. */
  refresh: () => Promise<void>;
}

/**
 * Etiqueta de um ingresso. Com `auto`, busca os dados e, se nunca foi impressa, imprime e registra CHECKIN.
 * Falhas viram mensagem; nunca travam o próximo check-in.
 */
export function useLabelPrint(ticketId: string, options: { auto: boolean; timeZone: string }): UseLabelPrint {
  const { auto, timeZone } = options;
  const [state, setState] = useState<LabelState>({ kind: 'idle' });
  const [label, setLabel] = useState<BadgeLabel | null>(null);
  const busy = useRef(false);
  const started = useRef<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback(
    async (kind: PrintKind, force: boolean) => {
      if (busy.current) return;
      busy.current = true;
      if (alive.current) setState({ kind: 'working' });
      let data: BadgeLabel;
      try {
        data = await fetchBadgeLabel(ticketId);
      } catch {
        fail('Não foi possível buscar os dados da etiqueta. O check-in está registrado; use "Reimprimir etiqueta".');
        return;
      }
      if (alive.current) setLabel(data);
      if (!force && data.printCount > 0) {
        busy.current = false;
        if (alive.current) setState({ kind: 'already', lastPrintedAt: data.lastPrintedAt });
        return;
      }
      let printer: string | null;
      try {
        printer = await printOnThisComputer(data);
      } catch (error) {
        fail(
          error instanceof PoolError
            ? error.message
            : 'Não foi possível enviar a etiqueta para a impressora. Tente "Reimprimir etiqueta".',
        );
        return;
      }
      const at = new Date().toISOString();
      try {
        await recordPrints(kind, [ticketId]);
        setLastPrint({ at, ok: true, message: `Etiqueta enviada às ${formatTime(at, timeZone)}${printer ? ` na ${printer}` : ''}` });
        busy.current = false;
        if (alive.current) setState({ kind: 'printed', at });
      } catch {
        fail('Etiqueta enviada, mas o registro da impressão falhou. Não imprima de novo sem conferir.', at);
      }

      function fail(message: string, sentAt?: string) {
        busy.current = false;
        setLastPrint({ at: sentAt ?? new Date().toISOString(), ok: false, message });
        if (alive.current) setState({ kind: 'error', message });
      }
    },
    [ticketId, timeZone],
  );

  useEffect(() => {
    if (!auto || started.current === ticketId) return;
    started.current = ticketId;
    void run('CHECKIN', false);
  }, [auto, ticketId, run]);

  const reprint = useCallback(() => run('REPRINT', true), [run]);
  const refresh = useCallback(async () => {
    try {
      const data = await fetchBadgeLabel(ticketId);
      if (alive.current) setLabel(data);
    } catch {
      /* a prévia fica como estava; a reimpressão busca os dados de novo */
    }
  }, [ticketId]);
  return { state, label, reprint, refresh };
}
