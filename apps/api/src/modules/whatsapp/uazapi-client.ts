/** Cliente mínimo da uazapi (https://docs.uazapi.com): estado da instância e envio de texto. */

export type UazapiErrorKind = 'http' | 'config' | 'network' | 'timeout';

export class UazapiError extends Error {
  constructor(
    message: string,
    readonly kind: UazapiErrorKind,
    readonly status = 0,
    readonly data: unknown = null,
  ) {
    super(message);
    this.name = 'UazapiError';
  }
}

export interface UazapiConnection {
  baseUrl: string;
  token: string;
}

export interface InstanceState {
  state: string;
  connected: boolean;
}

const UNAUTHORIZED_HINT =
  'Token recusado pela uazapi (HTTP 401). Use o token da instância (não o admintoken do servidor) e confira se a Server URL é a do servidor onde a instância foi criada.';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function errorMessage(data: unknown, status: number): string {
  if (status === 401) return UNAUTHORIZED_HINT;
  const record = asRecord(data);
  for (const key of ['provider_message_ptbr', 'message_ptbr', 'error', 'message']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 200);
  }
  return `A uazapi respondeu HTTP ${status}.`;
}

async function request(
  conn: UazapiConnection | null,
  path: string,
  options: { method?: string; body?: unknown; timeoutMs: number },
): Promise<unknown> {
  if (!conn?.baseUrl || !conn.token) {
    throw new UazapiError('WhatsApp não configurado: informe a Server URL e o token da instância.', 'config');
  }
  let response: Response;
  try {
    response = await fetch(conn.baseUrl + path, {
      method: options.method ?? 'GET',
      headers: {
        token: conn.token,
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new UazapiError('Tempo esgotado aguardando a uazapi.', 'timeout');
    }
    const code = asRecord(error instanceof Error ? error.cause : null)['code'];
    throw new UazapiError(`Falha de conexão com a uazapi${typeof code === 'string' ? ` (${code})` : ''}.`, 'network');
  }
  const text = await response.text();
  let data: unknown = text;
  try {
    data = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    // resposta que não é JSON: segue com o texto
  }
  if (!response.ok) throw new UazapiError(errorMessage(data, response.status), 'http', response.status, data);
  return data;
}

export async function instanceStatus(conn: UazapiConnection | null, timeoutMs = 10_000): Promise<InstanceState> {
  const data = asRecord(await request(conn, '/instance/status', { timeoutMs }));
  const status = asRecord(data['status']);
  const instance = asRecord(data['instance']);
  const instanceStatusText = instance['status'];
  return {
    state:
      typeof instanceStatusText === 'string' && instanceStatusText
        ? instanceStatusText
        : status['connected']
          ? 'connected'
          : 'disconnected',
    connected: Boolean(status['connected'] && status['loggedIn'] !== false),
  };
}

export async function sendText(conn: UazapiConnection | null, number: string, text: string): Promise<void> {
  await request(conn, '/send/text', { method: 'POST', body: { number, text, linkPreview: true }, timeoutMs: 60_000 });
}

/** Erros que tornam inútil continuar o lote (todo envio seguinte falharia). Devolve o motivo, ou null. */
export function fatalReason(error: unknown): string | null {
  if (!(error instanceof UazapiError)) return null;
  if (error.kind === 'config') return 'WhatsApp não configurado.';
  if (error.kind === 'network') return 'sem conexão com a uazapi.';
  if (error.status === 401) return 'a uazapi recusou o token. Confira a conexão em Configurações.';
  const data = asRecord(error.data);
  if (data['error_key'] === 'WHATSAPP_REACHOUT_TIMELOCK' || data['provider_code'] === 463) {
    return 'o WhatsApp restringiu temporariamente o número (erro 463). Aguarde antes de retomar.';
  }
  if (/not connected|no active session|disconnected|not logged/i.test(error.message)) {
    return 'a instância do WhatsApp está desconectada.';
  }
  return null;
}
