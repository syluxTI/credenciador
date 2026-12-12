import type { ValidateTicketResponse } from '@credenciador/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError } from '@/lib/api';
import { useCriticalOperation } from '@/lib/critical-operation';
import { queryKeys } from '@/lib/query-keys';
import { newRequestId } from '@/lib/uuid';
import { validateTicket, type ValidateInput } from './api';
import { playResultSound, vibrate, type ResultTone } from './sound';

/** Tempo limite de cada tentativa e número de repetições automáticas (docs/04 §8.6). */
export const ATTEMPT_TIMEOUT_MS = 6000;
export const MAX_AUTO_RETRIES = 2;

export type FlowPhase =
  | { kind: 'idle' }
  | { kind: 'verifying'; slow: boolean }
  | { kind: 'result'; result: Exclude<ValidateTicketResponse, { outcome: 'NEEDS_CONFIRMATION' }> }
  | { kind: 'confirm'; result: Extract<ValidateTicketResponse, { outcome: 'NEEDS_CONFIRMATION' }>; input: ValidateInput }
  /** Sem resposta confiável do servidor (sem rede, lentidão, 429/5xx): NADA foi decidido. */
  | {
      kind: 'unverified';
      message: string;
      input: ValidateInput;
      requestId: string;
      offline: boolean;
      /** Espera exigida pelo servidor (429): "Tentar de novo" só libera depois dela. */
      retryAfterSeconds?: number;
    }
  /** Sessão expirou no meio da leitura: pede a senha na própria tela e reenvia com o MESMO requestId. */
  | { kind: 'reauth'; input: ValidateInput; requestId: string }
  /** Erro definitivo (ex.: evento fechado, leitura reutilizada). */
  | { kind: 'error'; message: string };

export function toneOf(result: ValidateTicketResponse): ResultTone {
  switch (result.outcome) {
    case 'VALID':
      return 'valid';
    case 'ALREADY_USED':
      return 'used';
    case 'INVALID':
      return result.reason === 'UNRECOGNIZED' ? 'neutral' : 'invalid';
    default:
      return 'neutral';
  }
}

const OFFLINE_MESSAGE =
  'Sem conexão com a internet. O credenciamento só é feito com o sistema conectado: nada foi registrado. Reconecte e tente de novo, ou chame o responsável.';

/**
 * Máquina de estados do credenciamento: envia ao servidor (que decide tudo), com requestId por leitura,
 * tempo limite de 6 s, até 2 repetições com o MESMO requestId e estado "NÃO VERIFICADO" quando esgota.
 */
export function useValidationFlow() {
  const client = useQueryClient();
  const [phase, setPhase] = useState<FlowPhase>({ kind: 'idle' });
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Enquanto há validação em curso ou resultado na tela, a PWA não oferece atualização.
  useCriticalOperation(phase.kind !== 'idle');

  const run = useCallback(
    async (input: ValidateInput, requestId: string): Promise<void> => {
      if (busy.current) return;
      if (!navigator.onLine) {
        setPhase({ kind: 'unverified', message: OFFLINE_MESSAGE, input, requestId, offline: true });
        return;
      }
      busy.current = true;
      setPhase({ kind: 'verifying', slow: false });
      try {
        for (let attempt = 0; ; attempt += 1) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
          try {
            const result = await validateTicket(input, requestId, controller.signal);
            clearTimeout(timer);
            if (!mounted.current) return;
            const tone = toneOf(result);
            vibrate(tone);
            playResultSound(tone);
            if (result.outcome === 'NEEDS_CONFIRMATION') setPhase({ kind: 'confirm', result, input });
            else setPhase({ kind: 'result', result });
            if (result.outcome === 'VALID' || result.outcome === 'ALREADY_USED') {
              void client.invalidateQueries({ queryKey: ['checkin'] });
              void client.invalidateQueries({ queryKey: queryKeys.validations.all });
            }
            return;
          } catch (error) {
            clearTimeout(timer);
            if (!mounted.current) return;
            const timedOut = error instanceof DOMException && error.name === 'AbortError';
            const network = isApiError(error) && (error.code === 'NETWORK_ERROR' || error.status >= 500);
            if ((timedOut || network) && attempt < MAX_AUTO_RETRIES) {
              setPhase({ kind: 'verifying', slow: true });
              continue;
            }
            if (isApiError(error) && error.status === 401) {
              // a sessão expirou: nada foi decidido; a leitura fica guardada até a reautenticação
              setPhase({ kind: 'reauth', input, requestId });
              return;
            }
            if (isApiError(error) && (error.code === 'RATE_LIMITED' || error.status === 429)) {
              setPhase({
                kind: 'unverified',
                message: error.message,
                input,
                requestId,
                offline: false,
                ...(error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {}),
              });
              return;
            }
            if (timedOut || network) {
              setPhase({
                kind: 'unverified',
                message: 'Não foi possível confirmar o resultado com o servidor. Toque em Tentar de novo: a mesma leitura será conferida sem duplicar.',
                input,
                requestId,
                offline: false,
              });
              return;
            }
            setPhase({
              kind: 'error',
              message: isApiError(error) ? error.message : 'Não foi possível validar o ingresso. Tente novamente.',
            });
            return;
          }
        }
      } finally {
        busy.current = false;
      }
    },
    [client],
  );

  /** Nova leitura/confirmação: requestId novo. */
  const submit = useCallback((input: ValidateInput) => run(input, newRequestId()), [run]);
  /** Repetição da MESMA leitura (mesmo requestId): nunca vira "já utilizado" por engano. */
  const retry = useCallback(() => {
    if (phase.kind === 'unverified') void run(phase.input, phase.requestId);
  }, [phase, run]);
  /** Depois de entrar de novo: reenvia a leitura pendente com o MESMO requestId. */
  const resumeAfterReauth = useCallback(() => {
    if (phase.kind === 'reauth') void run(phase.input, phase.requestId);
  }, [phase, run]);
  const reset = useCallback(() => setPhase({ kind: 'idle' }), []);

  return { phase, submit, retry, resumeAfterReauth, reset };
}
