import { useSyncExternalStore } from 'react';

/**
 * Estado local do "computador de impressão" (host): resultado do último heartbeat e registro das etiquetas
 * recebidas no dia. Só neste aparelho (memória + localStorage), nunca vai ao servidor. Sem conteúdo de QR nem documento.
 */

const LOG_PREFIX = 'horsepass:print-log:';
const MAX_ENTRIES = 100;
/** Sem heartbeat bem-sucedido há mais que isto, a conexão é tratada como perdida (3 ciclos de 20 s). */
export const BEAT_STALE_MS = 65_000;

const listeners = new Set<() => void>();
function emit(): void {
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ── Heartbeat ────────────────────────────────────────────────────────────────
export interface HostBeat {
  /** Instante (ms) do último heartbeat bem-sucedido; null = nenhum ainda. */
  okAt: number | null;
  /** O último heartbeat falhou (rede ou sessão caída). */
  failing: boolean;
}
let beat: HostBeat = { okAt: null, failing: false };

export function recordBeat(ok: boolean): void {
  beat = ok ? { okAt: Date.now(), failing: false } : { okAt: beat.okAt, failing: true };
  emit();
}
export function resetBeat(): void {
  beat = { okAt: null, failing: false };
  emit();
}
export function useHostBeat(): HostBeat {
  return useSyncExternalStore(subscribe, () => beat, () => beat);
}

// ── Janela de impressão (Chrome sem --kiosk-printing) ───────────────────────
let printDialogAt: string | null = null;
/** A impressão abriu a janela de confirmação: a tela do host avisa que este Chrome não imprime sozinho. */
export function recordPrintDialog(at: string = new Date().toISOString()): void {
  printDialogAt = at;
  emit();
}
export function clearPrintDialog(): void {
  printDialogAt = null;
  emit();
}
export function usePrintDialogAt(): string | null {
  return useSyncExternalStore(subscribe, () => printDialogAt, () => printDialogAt);
}

// ── Heartbeat imediato ──────────────────────────────────────────────────────
const beatRequests = new Set<() => void>();
/** Pede ao agente um heartbeat agora (ex.: trocou o nome). Com o agente desligado, nada acontece. */
export function requestBeat(): void {
  beatRequests.forEach((fn) => fn());
}
export function onBeatRequest(fn: () => void): () => void {
  beatRequests.add(fn);
  return () => {
    beatRequests.delete(fn);
  };
}

// ── Registro do dia ──────────────────────────────────────────────────────────
export interface HostLogEntry {
  /** Id do trabalho de impressão. */
  id: string;
  /** ISO. */
  at: string;
  name: string;
  /** Quem pediu (pode estar vazio). */
  by: string;
  ok: boolean;
  printer?: string;
}

/** Dia local (AAAA-MM-DD) do aparelho: o registro recomeça a cada dia. */
export function dayKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function isEntry(value: unknown): value is HostLogEntry {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.at === 'string' && typeof v.name === 'string' && typeof v.by === 'string' && typeof v.ok === 'boolean';
}

export function loadHostLog(day: string = dayKey()): HostLogEntry[] {
  try {
    const raw = localStorage.getItem(LOG_PREFIX + day);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

let logCache: { day: string; entries: HostLogEntry[] } | null = null;

function currentLog(): HostLogEntry[] {
  const day = dayKey();
  if (!logCache || logCache.day !== day) logCache = { day, entries: loadHostLog(day) };
  return logCache.entries;
}

/** Registra (ou atualiza, pelo id) uma etiqueta recebida neste computador. Guarda só os dias de hoje; apaga os antigos. */
export function recordHostPrint(entry: HostLogEntry): void {
  const day = dayKey();
  const rest = currentLog().filter((e) => e.id !== entry.id);
  const entries = [...rest, entry].slice(-MAX_ENTRIES);
  logCache = { day, entries };
  try {
    localStorage.setItem(LOG_PREFIX + day, JSON.stringify(entries));
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(LOG_PREFIX) && key !== LOG_PREFIX + day) localStorage.removeItem(key);
    }
  } catch {
    /* sem armazenamento: o registro vale nesta sessão */
  }
  emit();
}

/** Registro de hoje, do mais recente para o mais antigo. */
export function useHostLog(): HostLogEntry[] {
  const entries = useSyncExternalStore(subscribe, currentLog, currentLog);
  return [...entries].sort((a, b) => b.at.localeCompare(a.at));
}

/** Só para testes. */
export function resetHostStateForTests(): void {
  beat = { okAt: null, failing: false };
  logCache = null;
  printDialogAt = null;
  emit();
}
