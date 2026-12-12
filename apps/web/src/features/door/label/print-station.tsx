import { hasAnyRole, PRINT_STATION_HEARTBEAT_SECONDS, ROLE_GROUPS } from '@credenciador/shared';
import { useEffect, useRef } from 'react';
import { useSession } from '@/features/auth/session';
import { isApiError } from '@/lib/api';
import { useSseEvent } from '@/lib/use-sse';
import { formatTime } from '@/lib/format';
import { loadEntryPoint } from '../use-door-paths';
import { setActiveStationName, setLastRemotePrint, usePrintLabelsSetting } from './label-config';
import { onBeatRequest, recordBeat, recordHostPrint, resetBeat } from './host-station';
import { PoolError, poolCapacity, printOnThisComputer, usablePrinterAliases, usePoolRefresh } from './printer-pool';
import { claimPrintJob, heartbeatStation, reportPrintJobResult } from './remote-api';
import {
  getPrinterName,
  getStationId,
  isAnnouncing,
  releasePrintStation,
  sameStationGroup,
  setAnnouncing,
} from './station-id';

export { getStationId };

export const DEFAULT_STATION_NAME = 'Computador do portão';

export function stationName(): string {
  return loadEntryPoint().trim() || DEFAULT_STATION_NAME;
}

/**
 * Agente do computador de impressão (monte uma vez, no layout raiz). Com "Imprimir etiquetas neste computador"
 * ligado e perfil de credenciamento: anuncia o computador (heartbeat), recebe os trabalhos pelo SSE e pela resposta
 * do heartbeat, pega (claim), imprime e informa o resultado. Cada trabalho é tratado uma única vez.
 *
 * Uma etiqueta por vez: enquanto imprime, os trabalhos novos esperam na fila local SEM pegar. Assim, com várias
 * impressoras no mesmo computador (um Chrome por impressora, mesmo nome = mesmo grupo), quem está livre pega
 * primeiro e as impressoras trabalham ao mesmo tempo.
 */
export function PrintStationAgent() {
  const { user, roles } = useSession();
  const [printEnabled] = usePrintLabelsSetting();
  const enabled = user !== null && printEnabled && hasAnyRole(roles, ROLE_GROUPS.CHECKIN);
  // Trabalhos já tratados ou em andamento (nunca imprime o mesmo duas vezes).
  const handled = useRef(new Set<string>());
  const queue = useRef<string[]>([]);
  const active = useRef(0);
  usePoolRefresh(enabled);

  const process = useRef<(jobId: string) => Promise<void>>(() => Promise.resolve());
  useEffect(() => {
    const handle = async (jobId: string) => {
      // Desligou enquanto o trabalho esperava: não pega (outra impressora ou o próximo heartbeat cuidam dele).
      if (!isAnnouncing()) {
        handled.current.delete(jobId);
        return;
      }
      const stationId = getStationId();
      let claimed;
      try {
        claimed = await claimPrintJob(jobId, stationId);
      } catch (error) {
        // 409: outro computador pegou, expirou ou já terminou. Outro erro (rede): o próximo heartbeat tenta de novo.
        if (!(isApiError(error) && error.status === 409)) handled.current.delete(jobId);
        return;
      }
      let ok = true;
      let reason = '';
      let printer: string | null = null;
      try {
        printer = await printOnThisComputer(claimed.label, claimed.job.requestedPrinter ?? null);
      } catch (error) {
        ok = false;
        reason = error instanceof PoolError ? error.message : 'A impressão não foi enviada à impressora';
      }
      const at = new Date().toISOString();
      const who = claimed.job.requestedByName;
      recordHostPrint({ id: jobId, at, name: claimed.job.name, by: who, ok, ...(printer ? { printer } : {}) });
      setLastRemotePrint({
        at,
        ok,
        message: ok
          ? `Etiqueta de ${claimed.job.name} (pedida por ${who}) às ${formatTime(at)}${printer ? ` na ${printer}` : ''}`
          : `Etiqueta de ${claimed.job.name} não saiu: ${reason}`,
      });
      const body = ok
        ? { stationId, ok: true, ...(printer ? { printerName: printer } : {}) }
        : { stationId, ok: false, error: reason.slice(0, 200) };
      void (async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            await reportPrintJobResult(jobId, body);
            return;
          } catch (error) {
            if (isApiError(error) && error.status === 409) return;
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        }
      })();
    };
    const drain = (): void => {
      while (active.current < poolCapacity()) {
        const next = queue.current.shift();
        if (next === undefined) return;
        active.current += 1;
        void handle(next).finally(() => {
          active.current -= 1;
          drain();
        });
      }
    };
    process.current = async (jobId: string) => {
      if (!enabled || !isAnnouncing() || handled.current.has(jobId)) return;
      handled.current.add(jobId);
      queue.current.push(jobId);
      drain();
      await Promise.resolve();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    setAnnouncing(true);
    const beat = async () => {
      // Saindo (logout em andamento): não volta a se anunciar.
      if (!isAnnouncing()) return;
      try {
        const response = await heartbeatStation(getStationId(), stationName(), getPrinterName(), usablePrinterAliases());
        if (stopped) return;
        setActiveStationName(response.station.name);
        recordBeat(true);
        response.pendingJobIds.forEach((id) => void process.current(id));
      } catch {
        if (!stopped) recordBeat(false);
        /* sem rede ou sessão caída: tenta no próximo ciclo */
      }
    };
    void beat();
    const timer = setInterval(() => void beat(), PRINT_STATION_HEARTBEAT_SECONDS * 1000);
    // Nome trocado na tela do host: anuncia na hora (os celulares veem o nome novo sem esperar o ciclo).
    const offRequest = onBeatRequest(() => void beat());
    // Em segundo plano o navegador espaça os timers: ao voltar, renova na hora (status real e trabalhos pendentes).
    const onVisible = () => {
      if (document.visibilityState === 'visible') void beat();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      offRequest();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);

  // Desligou a opção (ou saiu): o computador some da lista na hora.
  const wasEnabled = useRef(false);
  useEffect(() => {
    if (wasEnabled.current && !enabled) {
      setActiveStationName(null);
      resetBeat();
      void releasePrintStation();
    }
    wasEnabled.current = enabled;
  }, [enabled]);

  useSseEvent('etiqueta:fila', (payload) => {
    // Dele, de "qualquer computador" ou de outra impressora do mesmo computador (mesmo nome).
    const mine =
      payload.stationId === null ||
      payload.stationId === getStationId() ||
      (typeof payload.stationName === 'string' && sameStationGroup(payload.stationName, stationName()));
    if (mine) void process.current(payload.jobId);
  });

  return null;
}
