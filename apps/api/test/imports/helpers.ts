/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { normalizeKey } from '@credenciador/shared';
import { createEvent, type TestApp, type TestClient } from '../helpers/index.js';

export const HEADER = ['Nome', 'CPF', 'E-mail', 'Telefone', 'Pedido', 'Código do ingresso', 'Categoria', 'Status'];

/** CSV com ";" (UTF-8). */
export const csv = (lines: string[][], separator = ';'): Buffer =>
  Buffer.from(lines.map((line) => line.join(separator)).join('\n'), 'utf8');

/** Linha no padrão HEADER. */
export const line = (cpf: string, extra: Partial<Record<'name' | 'email' | 'phone' | 'order' | 'ticket' | 'category' | 'status', string>> = {}): string[] => [
  extra.name ?? 'Fulano de Tal',
  cpf,
  extra.email ?? '',
  extra.phone ?? '',
  extra.order ?? '',
  extra.ticket ?? '',
  extra.category ?? '',
  extra.status ?? 'Pago',
];

export async function newEvent(ctx: TestApp) {
  return createEvent(ctx, { isDefault: false });
}

export async function upload(client: TestClient, buffer: Buffer, filename: string, eventId?: string) {
  const request = client.post('/imports').attach('file', buffer, { filename });
  if (eventId) void request.field('eventId', eventId);
  return request;
}

/** Mapeia usando as sugestões automáticas e classifica a situação pelas sugestões; devolve a resposta do PUT. */
export async function mapSuggested(client: TestClient, imp: any, options: Record<string, unknown> = {}) {
  const mapping = { ...imp.suggestedMapping };
  const authColumn = imp.columns.find((c: any) => c.index === mapping.authorization);
  const authorizationValues: Record<string, string> = {};
  for (const item of authColumn?.distinctValues ?? []) {
    if (item.suggestion) authorizationValues[normalizeKey(item.value)] = item.suggestion;
  }
  return client.put(`/imports/${imp.id}/mapping`).send({ mapping, options: { authorizationValues, ...options } });
}

export async function waitDone(client: TestClient, id: string): Promise<any> {
  for (let i = 0; i < 200; i += 1) {
    const response = await client.get(`/imports/${id}`);
    if (response.body.status !== 'PROCESSING') return response.body;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('a importação não terminou a tempo');
}

export async function allRows(client: TestClient, id: string, query = ''): Promise<any[]> {
  const response = await client.get(`/imports/${id}/rows?pageSize=100${query}`);
  return response.body.items;
}
