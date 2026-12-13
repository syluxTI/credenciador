import { useSyncExternalStore } from 'react';

const KEY = 'horsepass:print-labels';

/**
 * Padrão: DESLIGADO em todo aparelho. Só vira computador de impressão (host) quem liga de propósito na tela do host
 * (/credenciamento/impressao) e dá o nome. Antes, computador de admin/credenciador já vinha ligado e aparecia em
 * "Imprimir em" nos celulares (ajuste de 18/11).
 */
export function defaultPrintLabels(): boolean {
  return false;
}

/** Configuração POR APARELHO (localStorage; nunca vai ao servidor). */
export function loadPrintLabels(): boolean {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'on') return true;
    if (stored === 'off') return false;
  } catch {
    /* sem armazenamento: vale o padrão */
  }
  return defaultPrintLabels();
}

let memory: boolean | null = null;
const listeners = new Set<() => void>();
function emit(): void {
  listeners.forEach((fn) => fn());
}

export function savePrintLabels(value: boolean): void {
  memory = value;
  try {
    localStorage.setItem(KEY, value ? 'on' : 'off');
  } catch {
    /* sem armazenamento: vale nesta sessão */
  }
  emit();
}

function snapshot(): boolean {
  return memory ?? loadPrintLabels();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Liga/desliga a impressão de etiquetas neste aparelho. */
export function usePrintLabelsSetting(): [boolean, (value: boolean) => void] {
  const value = useSyncExternalStore(subscribe, snapshot, () => false);
  return [value, savePrintLabels];
}

/** Só para testes: volta ao estado inicial. */
export function resetPrintLabelsForTests(): void {
  memory = null;
  lastPrint = null;
  lastRemote = null;
  stationName = null;
  targetMemory = undefined;
  emit();
}

export interface LastPrint {
  at: string;
  ok: boolean;
  message: string;
}
let lastPrint: LastPrint | null = null;

/** Resultado da última impressão feita neste aparelho (só memória). */
export function setLastPrint(value: LastPrint): void {
  lastPrint = value;
  emit();
}

export function useLastPrint(): LastPrint | null {
  return useSyncExternalStore(subscribe, () => lastPrint, () => null);
}

// ── Destino da impressão remota (só em aparelho que não imprime) ─────────────
const TARGET_KEY = 'horsepass:print-target';
/** Valor guardado para "Qualquer computador do portão". */
export const ANY_STATION = 'any';

/** Escolha por aparelho: id do computador, ANY_STATION ou null (sem escolha: vale o padrão calculado). */
export function loadPrintTarget(): string | null {
  try {
    return localStorage.getItem(TARGET_KEY);
  } catch {
    return null;
  }
}

let targetMemory: string | null | undefined;
export function savePrintTarget(value: string | null): void {
  targetMemory = value;
  try {
    if (value) localStorage.setItem(TARGET_KEY, value);
    else localStorage.removeItem(TARGET_KEY);
  } catch {
    /* sem armazenamento: vale nesta sessão */
  }
  emit();
}

function targetSnapshot(): string | null {
  return targetMemory === undefined ? loadPrintTarget() : targetMemory;
}

export function usePrintTargetSetting(): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(subscribe, targetSnapshot, () => null);
  return [value, savePrintTarget];
}

/** Só para testes. */
export function resetPrintTargetForTests(): void {
  targetMemory = undefined;
  emit();
}

// ── Computador de impressão: última etiqueta recebida de um celular ─────────
export interface RemotePrint {
  at: string;
  ok: boolean;
  message: string;
}
let lastRemote: RemotePrint | null = null;
export function setLastRemotePrint(value: RemotePrint): void {
  lastRemote = value;
  emit();
}
export function useLastRemotePrint(): RemotePrint | null {
  return useSyncExternalStore(subscribe, () => lastRemote, () => null);
}

/** Nome do computador de impressão exibido na tela (null = estação não está ativa). */
let stationName: string | null = null;
export function setActiveStationName(value: string | null): void {
  if (stationName === value) return;
  stationName = value;
  emit();
}
export function useActiveStationName(): string | null {
  return useSyncExternalStore(subscribe, () => stationName, () => null);
}
