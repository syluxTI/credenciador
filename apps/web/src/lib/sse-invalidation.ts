import type { SseEventName } from '@credenciador/shared';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from './query-keys';

/** Marcador "todas as consultas, menos a sessão". */
export const ALL_DOMAINS = '*';

/**
 * Consultas invalidadas por cada evento. O 1º elemento da chave de consulta é o "domínio" (ver query-keys.ts):
 * cada fatia deve usá-lo como raiz das próprias chaves para ser atualizada em tempo real.
 */
export const SSE_INVALIDATIONS: Record<SseEventName, readonly string[]> = {
  'checkin:novo': ['participants', 'checkin', 'door', 'reports', 'goal'],
  'pedido:atualizado': ['orders', 'my-sales', 'payments', 'approvals', 'participants', 'ranking', 'reports'],
  'venda:paga': ['goal', 'ranking', 'my-sales', 'orders', 'payments', 'reports'],
  'meta:atualizada': ['goal', 'ranking', 'my-sales', 'reports'],
  'meta:marco': ['goal'],
  'aviso:novo': ['notices'],
  'aprovacao:nova': ['approvals', 'orders'],
  'aprovacao:decidida': ['approvals', 'orders', 'goal', 'ranking', 'my-sales', 'payments'],
  'sessao:encerrada': [],
  // impressão remota: o agente da estação e o hook do celular tratam estes eventos direto
  'etiqueta:fila': [],
  'etiqueta:status': [],
  // reset para o evento real: tudo pode ter mudado (ALL_DOMAINS = todas as consultas, menos a sessão)
  'evento:resetado': [ALL_DOMAINS],
};

const SESSION_ROOT = queryKeys.session()[0];

/** Invalida tudo, menos a sessão (usado ao reconectar: o SSE não reenvia o que se perdeu). */
export function invalidateAllExceptSession(client: QueryClient): void {
  void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== SESSION_ROOT });
}

export function invalidateDomains(client: QueryClient, domains: readonly string[]): void {
  if (domains.length === 0) return;
  if (domains.includes(ALL_DOMAINS)) {
    invalidateAllExceptSession(client);
    return;
  }
  void client.invalidateQueries({ predicate: (query) => domains.includes(String(query.queryKey[0])) });
}
