import { DEFAULT_TIMEZONE } from '@/lib/format';
import { useCurrentEvent } from '@/features/events/queries';
import { newCustomerPath } from '@/features/customers/paths';

/** Rotas da porta (as mesmas para credenciador e administrador). */
export const DOOR_PATHS = {
  scan: '/credenciamento',
  search: '/credenciamento/buscar',
  /** Lista de clientes do credenciador (ajuste do PO, 18/11). */
  customers: '/credenciamento/clientes',
  /** Cadastro rápido de cliente a partir da porta: volta à lista e, ao salvar, abre o ingresso criado. */
  newParticipant: newCustomerPath({ back: '/credenciamento/clientes', next: '/credenciamento/ingresso/:ticketId' }),
  /** Computador de impressão (host): tela que fica aberta no computador ligado à QL-800. */
  printHost: '/credenciamento/impressao',
  /** Tela do ingresso do participante (QR, etiqueta e impressão). */
  ticket: (ticketId: string) => `/credenciamento/ingresso/${ticketId}`,
} as const;

/** Fuso do evento em operação (datas sempre mostradas nele). */
export function useEventTimeZone(): string {
  return useCurrentEvent().data?.timezone ?? DEFAULT_TIMEZONE;
}

const ENTRY_POINT_KEY = 'horsepass:door-entry-point';

/** Ponto de entrada lembrado neste aparelho (conveniência por pessoa; nunca decide nada). */
export function loadEntryPoint(): string {
  try {
    return localStorage.getItem(ENTRY_POINT_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveEntryPoint(value: string): void {
  try {
    if (value) localStorage.setItem(ENTRY_POINT_KEY, value);
    else localStorage.removeItem(ENTRY_POINT_KEY);
  } catch {
    /* sem armazenamento: o ponto só vale nesta sessão */
  }
}
