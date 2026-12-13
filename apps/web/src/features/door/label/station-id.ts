import { newRequestId } from '@/lib/uuid';
import { deleteStation } from './remote-api';

const STATION_ID_KEY = 'horsepass:print-station-id';

let memoryId: string | null = null;

/** Id deste computador de impressão: gerado uma vez e guardado no aparelho (sem armazenamento, vale na sessão). */
export function getStationId(): string {
  try {
    const stored = localStorage.getItem(STATION_ID_KEY);
    if (stored) return stored;
    const created = memoryId ?? newRequestId();
    memoryId = created;
    localStorage.setItem(STATION_ID_KEY, created);
    return created;
  } catch {
    memoryId ??= newRequestId();
    return memoryId;
  }
}

/** Este aparelho está se anunciando como computador de impressão (agente ligado). */
let announcing = false;

export function setAnnouncing(value: boolean): void {
  announcing = value;
}

export function isAnnouncing(): boolean {
  return announcing;
}

/**
 * Tira este computador da lista na hora (DELETE da estação) e para os anúncios. Chamado ao desligar a opção e
 * ANTES do logout: depois de sair a sessão já não vale e o computador ficaria "online" até o prazo acabar.
 */
export async function releasePrintStation(): Promise<void> {
  if (!announcing) return;
  announcing = false;
  await deleteStation(getStationId()).catch(() => undefined);
}

// ── Impressora deste Chrome ─────────────────────────────────────────────────
const PRINTER_KEY = 'horsepass:print-printer';
const PRINTER_MAX = 60;
let memoryPrinter: string | null = null;

/**
 * Impressora deste Chrome quando o computador tem várias. O atalho do Windows abre um Chrome (perfil separado) por
 * impressora e passa o nome dela na URL (?impressora=); fica guardada no aparelho. null = o computador tem uma só.
 */
export function getPrinterName(): string | null {
  try {
    return localStorage.getItem(PRINTER_KEY);
  } catch {
    return memoryPrinter;
  }
}

export function savePrinterName(value: string | null): void {
  const next = value?.trim().slice(0, PRINTER_MAX) || null;
  memoryPrinter = next;
  try {
    if (next) localStorage.setItem(PRINTER_KEY, next);
    else localStorage.removeItem(PRINTER_KEY);
  } catch {
    /* sem armazenamento: vale nesta sessão */
  }
}

/** Nomes do mesmo computador (grupo de impressoras): sem diferenciar maiúsculas nem espaços nas pontas. */
export function sameStationGroup(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');
}
