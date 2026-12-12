import { z } from 'zod';

export const AGENT_PORT = 17365;
export const AGENT_VERSION = '1';
export const AGENT_URL = `http://127.0.0.1:${AGENT_PORT}`;
const REQUEST_TIMEOUT_MS = 6_000;
const PRINT_TIMEOUT_MS = 40_000;

export const LABEL_MEDIA = ['address', 'continuous'] as const;
export type LabelMedia = (typeof LABEL_MEDIA)[number];

const printerSchema = z.object({
  name: z.string(),
  driver: z.string(),
  port: z.string(),
  online: z.boolean(),
  supported: z.boolean(),
  queued: z.number(),
});
export type AgentPrinter = z.infer<typeof printerSchema>;

const jobSchema = z.object({
  id: z.string(),
  printer: z.string(),
  state: z.enum(['printing', 'done']),
  problem: z.boolean(),
});
export type AgentJob = z.infer<typeof jobSchema>;

const statusSchema = z.object({
  version: z.string(),
  printers: z.array(printerSchema),
  jobs: z.array(jobSchema),
});
export type AgentStatus = z.infer<typeof statusSchema>;

const resultSchema = z.object({ ok: z.boolean(), error: z.string().optional() });

export class AgentError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'AgentError';
  }
}

async function call(path: string, body?: unknown, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${AGENT_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      signal: controller.signal,
      cache: 'no-store',
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new AgentError('AGENT_ERROR');
    return (await response.json()) as unknown;
  } catch (error) {
    if (error instanceof AgentError) throw error;
    throw new AgentError('AGENT_UNREACHABLE');
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAgentStatus(): Promise<AgentStatus> {
  const parsed = statusSchema.safeParse(await call('/status'));
  if (!parsed.success) throw new AgentError('AGENT_ERROR');
  return parsed.data;
}

export async function sendAgentPrint(input: { id: string; printer: string; media: LabelMedia; png: string }): Promise<void> {
  const parsed = resultSchema.safeParse(await call('/print', input, PRINT_TIMEOUT_MS));
  if (!parsed.success) throw new AgentError('AGENT_ERROR');
  if (!parsed.data.ok) throw new AgentError(parsed.data.error ?? 'PRINT_FAILED');
}

export async function cancelAgentPrint(id: string): Promise<void> {
  await call('/cancel', { id }).catch(() => undefined);
}
