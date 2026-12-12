import { readFileSync } from 'node:fs';
import { eventDataSchema, type EventData } from './schema.js';

/** Lê e valida o JSON (arquivo ou EVENT_DATA_JSON_B64). Nunca ecoa o conteúdo nos erros. */
export function readEventData(file: string | undefined, env: Record<string, string | undefined>): EventData {
  let raw: string;
  if (file) raw = readFileSync(file, 'utf8');
  else if (env['EVENT_DATA_JSON_B64']) raw = Buffer.from(env['EVENT_DATA_JSON_B64'], 'base64').toString('utf8');
  else throw new Error(`informe --file <caminho.json> ou a variável EVENT_DATA_JSON_B64.`);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('JSON inválido.');
  }
  const parsed = eventDataSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(raiz)'}: ${i.message}`).join('\n');
    throw new Error(`JSON fora do formato esperado:\n${issues}`);
  }
  return parsed.data;
}

