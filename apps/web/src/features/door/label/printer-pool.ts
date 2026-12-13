import type { BadgeLabel } from '@credenciador/shared';
import { useEffect, useSyncExternalStore } from 'react';
import { newRequestId } from '@/lib/uuid';
import { renderLabelPng } from './label-image';
import {
  AGENT_VERSION,
  AgentError,
  cancelAgentPrint,
  fetchAgentStatus,
  LABEL_MEDIA,
  sendAgentPrint,
  type AgentPrinter,
  type LabelMedia,
} from './local-agent';
import { printLabels } from './print';

const CONFIG_KEY = 'horsepass:printer-pool';
export const ALIAS_MAX = 40;
export const POOL_REFRESH_MS = 5_000;

export const poolTiming = {
  pollMs: 400,
  waitTimeoutMs: 25_000,
  problemGraceMs: 2_500,
  cooldownMs: 30_000,
};

export const AGENT_MISSING_MESSAGE =
  'O programa de impressão do HorsePass não está respondendo neste computador. Feche e abra pelo atalho do HorsePass.';
export const NO_PRINTER_MESSAGE = 'Nenhuma impressora ligada neste computador. Confira os cabos e se elas estão ligadas.';
export const NONE_ENABLED_MESSAGE = 'Nenhuma impressora marcada para uso neste computador.';

export class PoolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PoolError';
  }
}

interface PrinterConfig {
  alias: string;
  enabled: boolean;
  media: LabelMedia;
}
type Config = Record<string, PrinterConfig>;

export type AgentState = 'unknown' | 'missing' | 'ready';

export interface PoolPrinter extends AgentPrinter {
  alias: string;
  enabled: boolean;
  media: LabelMedia;
  usable: boolean;
}

export interface PoolSnapshot {
  agent: AgentState;
  outdated: boolean;
  printers: PoolPrinter[];
}

const EMPTY: PoolSnapshot = { agent: 'unknown', outdated: false, printers: [] };

let snapshot: PoolSnapshot = EMPTY;
let rawPrinters: AgentPrinter[] = [];
let fetchedAt = 0;
let lastVersion: string | null = null;
let pending: Promise<PoolSnapshot> | null = null;
let memoryConfig: Config | null = null;
let sequence = 0;
const inflight = new Map<string, number>();
const lastUsed = new Map<string, number>();
const cooldownUntil = new Map<string, number>();
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function isConfig(value: unknown): value is PrinterConfig {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.alias === 'string' && typeof v.enabled === 'boolean' && LABEL_MEDIA.includes(v.media as LabelMedia);
}

function loadConfig(): Config {
  if (memoryConfig) return memoryConfig;
  const config: Config = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '{}');
    if (typeof parsed === 'object' && parsed !== null) {
      for (const [name, value] of Object.entries(parsed)) if (isConfig(value)) config[name] = value;
    }
  } catch {
    return config;
  }
  return config;
}

function saveConfig(config: Config): void {
  memoryConfig = config;
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    return;
  }
}

function nextAlias(config: Config): string {
  const used = new Set(Object.values(config).map((entry) => entry.alias));
  for (let n = 1; ; n += 1) {
    const alias = `Impressora ${n}`;
    if (!used.has(alias)) return alias;
  }
}

function build(agent: AgentState, version: string | null): PoolSnapshot {
  let config = loadConfig();
  const sorted = [...rawPrinters].sort((a, b) => a.port.localeCompare(b.port) || a.name.localeCompare(b.name));
  let changed = false;
  for (const printer of sorted) {
    if (printer.supported && !config[printer.name]) {
      config = { ...config, [printer.name]: { alias: nextAlias(config), enabled: true, media: 'address' } };
      changed = true;
    }
  }
  if (changed) saveConfig(config);
  const printers = sorted.map((printer): PoolPrinter => {
    const entry = config[printer.name];
    const enabled = printer.supported && (entry?.enabled ?? false);
    return {
      ...printer,
      alias: entry?.alias ?? printer.name,
      enabled,
      media: entry?.media ?? 'address',
      usable: enabled && printer.online,
    };
  });
  return { agent, outdated: agent === 'ready' && version !== AGENT_VERSION, printers };
}

function publish(next: PoolSnapshot): PoolSnapshot {
  snapshot = next;
  emit();
  return next;
}

export function refreshPool(maxAgeMs = 0): Promise<PoolSnapshot> {
  if (maxAgeMs > 0 && snapshot.agent !== 'unknown' && Date.now() - fetchedAt < maxAgeMs) return Promise.resolve(snapshot);
  pending ??= fetchAgentStatus()
    .then((status) => {
      rawPrinters = status.printers;
      fetchedAt = Date.now();
      lastVersion = status.version;
      return publish(build('ready', status.version));
    })
    .catch(() => {
      rawPrinters = [];
      fetchedAt = Date.now();
      return publish(build('missing', null));
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}

function updateConfig(name: string, patch: Partial<PrinterConfig>): void {
  const config = loadConfig();
  const current = config[name];
  if (!current) return;
  saveConfig({ ...config, [name]: { ...current, ...patch } });
  publish(build(snapshot.agent, lastVersion));
}

export function setPrinterAlias(name: string, alias: string): void {
  const next = alias.trim().slice(0, ALIAS_MAX);
  if (next !== '') updateConfig(name, { alias: next });
}
export function setPrinterEnabled(name: string, enabled: boolean): void {
  updateConfig(name, { enabled });
}
export function setPrinterMedia(name: string, media: LabelMedia): void {
  updateConfig(name, { media });
}

export function usePool(): PoolSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
}

export function usePoolRefresh(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    void refreshPool();
    const timer = setInterval(() => void refreshPool(), POOL_REFRESH_MS);
    return () => clearInterval(timer);
  }, [active]);
}

export function choosePrinter(printers: readonly PoolPrinter[], tried: ReadonlySet<string>, now: number): PoolPrinter | null {
  const usable = printers.filter((printer) => printer.usable && !tried.has(printer.name));
  const rested = usable.filter((printer) => (cooldownUntil.get(printer.name) ?? 0) <= now);
  const candidates = rested.length > 0 ? rested : usable;
  const load = (printer: PoolPrinter) => (inflight.get(printer.name) ?? 0) + printer.queued;
  return (
    [...candidates].sort(
      (a, b) => load(a) - load(b) || (lastUsed.get(a.name) ?? 0) - (lastUsed.get(b.name) ?? 0) || a.alias.localeCompare(b.alias),
    )[0] ?? null
  );
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitPrinted(id: string): Promise<void> {
  const deadline = Date.now() + poolTiming.waitTimeoutMs;
  let problemSince: number | null = null;
  for (;;) {
    await sleep(poolTiming.pollMs);
    const status = await fetchAgentStatus();
    const job = status.jobs.find((entry) => entry.id === id);
    if (!job) throw new AgentError('JOB_LOST');
    if (job.state === 'done') return;
    if (job.problem) {
      problemSince ??= Date.now();
      if (Date.now() - problemSince >= poolTiming.problemGraceMs) throw new AgentError('PRINTER_PROBLEM');
    } else {
      problemSince = null;
    }
    if (Date.now() > deadline) throw new AgentError('TIMEOUT');
  }
}

export interface PoolPrintResult {
  name: string;
  alias: string;
}

type LabelContent = Pick<BadgeLabel, 'name' | 'tier' | 'category' | 'qrPayload'>;

export async function testPrinter(label: LabelContent, name: string): Promise<PoolPrintResult> {
  const png = await renderLabelPng(label);
  const current = await refreshPool();
  if (current.agent !== 'ready') throw new PoolError(AGENT_MISSING_MESSAGE);
  const printer = current.printers.find((entry) => entry.name === name);
  if (!printer || !printer.supported || !printer.online) throw new PoolError(NO_PRINTER_MESSAGE);
  for (const media of [printer.media, ...LABEL_MEDIA.filter((entry) => entry !== printer.media)]) {
    const id = newRequestId();
    try {
      await sendAgentPrint({ id, printer: printer.name, media, png });
      await waitPrinted(id);
      cooldownUntil.delete(printer.name);
      if (media !== printer.media) setPrinterMedia(printer.name, media);
      return { name: printer.name, alias: printer.alias };
    } catch (error) {
      if (error instanceof AgentError && error.code === 'AGENT_UNREACHABLE') throw new PoolError(AGENT_MISSING_MESSAGE);
      await cancelAgentPrint(id);
      await waitQueueEmpty(printer.name);
    }
  }
  throw new PoolError(
    `A ${printer.alias} recusou os dois tipos de rolo. Confira se há rolo, se a tampa está fechada e se a luz não está vermelha.`,
  );
}

async function waitQueueEmpty(name: string): Promise<void> {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await sleep(poolTiming.pollMs);
    const status = await fetchAgentStatus().catch(() => null);
    const printer = status?.printers.find((entry) => entry.name === name);
    if (!printer || printer.queued === 0) return;
  }
}

export function usablePrinterAliases(): string[] {
  if (snapshot.agent !== 'ready') return [];
  return snapshot.printers.filter((printer) => printer.usable).map((printer) => printer.alias);
}

export async function printWithPool(label: LabelContent, options: { preferred?: string | null } = {}): Promise<PoolPrintResult> {
  const png = await renderLabelPng(label);
  const tried = new Set<string>();
  let lastMessage = '';
  for (;;) {
    const current = await refreshPool();
    if (current.agent !== 'ready') throw new PoolError(AGENT_MISSING_MESSAGE);
    const preferred = options.preferred
      ? current.printers.find((printer) => printer.alias === options.preferred && printer.usable && !tried.has(printer.name))
      : undefined;
    const candidates = preferred ? [preferred] : current.printers;
    const printer = choosePrinter(candidates, tried, Date.now());
    if (!printer) {
      if (lastMessage !== '') throw new PoolError(lastMessage);
      throw new PoolError(candidates.some((entry) => entry.enabled) ? NO_PRINTER_MESSAGE : NONE_ENABLED_MESSAGE);
    }
    tried.add(printer.name);
    const id = newRequestId();
    inflight.set(printer.name, (inflight.get(printer.name) ?? 0) + 1);
    sequence += 1;
    lastUsed.set(printer.name, sequence);
    try {
      await sendAgentPrint({ id, printer: printer.name, media: printer.media, png });
      await waitPrinted(id);
      cooldownUntil.delete(printer.name);
      return { name: printer.name, alias: printer.alias };
    } catch (error) {
      if (error instanceof AgentError && error.code === 'AGENT_UNREACHABLE') throw new PoolError(AGENT_MISSING_MESSAGE);
      await cancelAgentPrint(id);
      await waitQueueEmpty(printer.name);
      cooldownUntil.set(printer.name, Date.now() + poolTiming.cooldownMs);
      lastMessage = `A ${printer.alias} não imprimiu. Confira se está ligada, com rolo e a tampa fechada.`;
    } finally {
      inflight.set(printer.name, Math.max(0, (inflight.get(printer.name) ?? 1) - 1));
    }
  }
}

export function poolCapacity(): number {
  if (snapshot.agent !== 'ready') return 1;
  return Math.max(1, snapshot.printers.filter((printer) => printer.usable).length);
}

export async function poolReady(): Promise<boolean> {
  const current = await refreshPool(2_000);
  return current.agent === 'ready' && current.printers.some((printer) => printer.supported);
}

export async function printOnThisComputer(label: BadgeLabel, preferred: string | null = null): Promise<string | null> {
  if (await poolReady()) return (await printWithPool(label, { preferred })).alias;
  await printLabels([label]);
  return null;
}

export function resetPoolForTests(): void {
  snapshot = EMPTY;
  rawPrinters = [];
  fetchedAt = 0;
  lastVersion = null;
  pending = null;
  memoryConfig = null;
  sequence = 0;
  inflight.clear();
  lastUsed.clear();
  cooldownUntil.clear();
  emit();
}
