import { request, expect, type APIRequestContext, type APIResponse } from '@playwright/test';

export const WEB = 'http://127.0.0.1:49173';
export const ADMIN_EMAIL = 'admin-e2e@mirante.local';
export const ADMIN_CPF = '52998224725';
export const ADMIN_SENHA = 'Senha-Forte-7391!';
export const ADMIN_SENHA_FINAL = 'Definitiva-Segura-6204!';
export const SENHA_EQUIPE = 'Girassol-Veloz-Montanha-77!';

/** Cliente HTTP autenticado (cookie de sessão + CSRF), na mesma origem da PWA (proxy /api). */
export class Api {
  csrf = '';
  constructor(readonly ctx: APIRequestContext) {}

  static async novo(): Promise<Api> {
    const ctx = await request.newContext({ baseURL: WEB, extraHTTPHeaders: { Origin: WEB } });
    return new Api(ctx);
  }

  private h(): Record<string, string> {
    return this.csrf ? { 'x-csrf-token': this.csrf } : {};
  }
  get(url: string) {
    return this.ctx.get(`/api/v1${url}`);
  }
  post(url: string, data?: unknown) {
    return this.ctx.post(`/api/v1${url}`, { data: data ?? {}, headers: this.h() });
  }
  patch(url: string, data: unknown) {
    return this.ctx.patch(`/api/v1${url}`, { data, headers: this.h() });
  }
  put(url: string, data: unknown) {
    return this.ctx.put(`/api/v1${url}`, { data, headers: this.h() });
  }
  upload(url: string, campos: Record<string, string>, arquivo: { name: string; mimeType: string; buffer: Buffer }) {
    return this.ctx.post(`/api/v1${url}`, { multipart: { ...campos, file: arquivo }, headers: this.h() });
  }
  async login(identifier: string, password: string): Promise<APIResponse> {
    const r = await this.ctx.post('/api/v1/auth/login', { data: { identifier, password } });
    if (r.ok()) this.csrf = ((await r.json()) as { csrfToken: string }).csrfToken;
    return r;
  }
  dispose() {
    return this.ctx.dispose();
  }
}

/** Corpo JSON tipado de forma frouxa (as respostas já são validadas pela API). */
export async function corpo<T = any>(r: APIResponse, esperado?: number): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (esperado !== undefined) expect(r.status(), await r.text()).toBe(esperado);
  return (await r.json()) as T;
}

/** Login do admin do bootstrap (e-mail ou CPF); na primeira vez troca a senha inicial. */
export async function loginAdmin(): Promise<Api> {
  const api = await Api.novo();
  let r = await api.login(ADMIN_EMAIL, ADMIN_SENHA_FINAL);
  if (r.status() !== 200) {
    r = await api.login(ADMIN_EMAIL, ADMIN_SENHA);
    expect(r.status(), 'login do admin').toBe(200);
    const t = await api.post('/profile/change-password', {
      currentPassword: ADMIN_SENHA,
      newPassword: ADMIN_SENHA_FINAL,
      newPasswordConfirmation: ADMIN_SENHA_FINAL,
    });
    expect(t.status(), await t.text()).toBe(200);
    api.csrf = ((await t.json()) as { csrfToken: string }).csrfToken;
  }
  return api;
}

export const sufixo = () => Math.random().toString(36).slice(2, 8);

/** CPF válido aleatório (só dígitos). */
export function cpfAleatorio(): string {
  const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  if (new Set(n).size === 1) n[0] = (n[0]! + 1) % 10;
  const dv = (base: number[]) => {
    const soma = base.reduce((s, d, i) => s + d * (base.length + 1 - i), 0);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(n);
  const d2 = dv([...n, d1]);
  return [...n, d1, d2].join('');
}

export const whatsappAleatorio = () => `55119${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

export type Perfil = 'ADMIN' | 'LEADER' | 'CASHIER' | 'SELLER' | 'CREDENTIALER';

export interface Pessoa {
  id: string;
  nome: string;
  primeiroNome: string;
  cpf: string;
  senha: string;
  token: string;
  api: Api;
}

/** Cadastra pessoa da equipe pelo admin e devolve o convite (token do fragmento do link). */
export async function cadastrarPessoa(admin: Api, perfis: Perfil[], primeiroNome: string, extra: { teamName?: string; leaderId?: string } = {}) {
  const nome = `${primeiroNome} Testador ${sufixo()}`;
  const cpf = cpfAleatorio();
  const r = await admin.post('/users', { name: nome, cpf, whatsapp: whatsappAleatorio(), roles: perfis, ...extra });
  const body = await corpo<{ user: { id: string }; invite: { url: string } }>(r, 201);
  const token = body.invite.url.split('#')[1] as string;
  return { id: body.user.id, nome, primeiroNome, cpf, token };
}

/** Cadastra, aceita o convite pela API (senha forte) e devolve a pessoa já logada. */
export async function criarPessoa(admin: Api, perfis: Perfil[], primeiroNome: string, extra: { teamName?: string; leaderId?: string } = {}): Promise<Pessoa> {
  const p = await cadastrarPessoa(admin, perfis, primeiroNome, extra);
  const api = await Api.novo();
  const aceite = await api.ctx.post('/api/v1/auth/invite/accept', {
    data: { token: p.token, password: SENHA_EQUIPE, passwordConfirmation: SENHA_EQUIPE },
  });
  expect(aceite.status(), await aceite.text()).toBe(201);
  api.csrf = ((await aceite.json()) as { csrfToken: string }).csrfToken;
  return { ...p, senha: SENHA_EQUIPE, api };
}

/** PNG 1x1 válido (comprovante e foto de teste, gerados no próprio teste). */
export function pngPequeno(): Buffer {
  return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
}

/** PNG distinto a cada chamada (comprovantes repetidos acionam o aviso de duplicidade). */
export function pngUnico(): Buffer {
  const base = pngPequeno();
  return Buffer.concat([base, Buffer.from(sufixo() + sufixo())]);
}

export async function enviarComprovante(api: Api): Promise<string> {
  const r = await api.upload('/files', { purpose: 'PAYMENT_RECEIPT' }, { name: 'comprovante.png', mimeType: 'image/png', buffer: pngUnico() });
  return (await corpo<{ id: string }>(r, 201)).id;
}

/** Importa participantes por CSV (CPF, nome, e-mail, categoria, código do ingresso) e espera concluir. */
export async function importarParticipantes(admin: Api, linhas: { cpf: string; nome: string; email: string; codigo: string; categoria?: string }[]) {
  const csv = ['CPF,Nome,E-mail,Categoria,Codigo', ...linhas.map((l) => `${l.cpf},${l.nome},${l.email},${l.categoria ?? 'Pista'},${l.codigo}`)].join('\n');
  const up = await admin.upload('/imports', {}, { name: 'participantes-e2e.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  const imp = await corpo<{ id: string }>(up, 201);
  const map = await admin.put(`/imports/${imp.id}/mapping`, {
    mapping: { document: 0, name: 1, email: 2, category: 3, externalTicketId: 4 },
    options: { source: 'SPREADSHEET', updateExisting: true, allowHolderChange: false, headerRow: 1 },
  });
  expect(map.status(), await map.text()).toBe(200);
  const conf = await admin.post(`/imports/${imp.id}/confirm`, {});
  expect(conf.status(), await conf.text()).toBe(202);
  await expect
    .poll(async () => ((await (await admin.get(`/imports/${imp.id}`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('COMPLETED');
}

export interface Participante {
  customerId: string;
  nome: string;
  cpf: string;
  codigo: string;
}

/** Importa um participante e devolve o id do cliente. */
export async function criarParticipante(admin: Api, prefixo: string): Promise<Participante> {
  const p = { cpf: cpfAleatorio(), nome: `${prefixo} Participante ${sufixo()}`, email: `${prefixo}-${sufixo()}@e2e.test`, codigo: `E2E-${sufixo()}-${sufixo()}`.toUpperCase() };
  await importarParticipantes(admin, [p]);
  const lista = await corpo<{ items: { id: string }[] }>(await admin.get(`/customers?search=${encodeURIComponent(p.nome)}`), 200);
  expect(lista.items.length).toBe(1);
  return { customerId: lista.items[0]!.id, nome: p.nome, cpf: p.cpf, codigo: p.codigo };
}

/** Check-in pela API (QR externo confirmado) para o participante ficar ativo no dia. */
export async function credenciar(quem: Api, codigo: string) {
  const r = await quem.post('/tickets/validate', { method: 'QR', payload: codigo, confirm: true, requestId: crypto.randomUUID(), entryPoint: 'Portão E2E' });
  const b = await corpo<{ outcome: string }>(r, 200);
  expect(b.outcome).toBe('VALID');
}

export async function criarProduto(admin: Api, nome: string, cents = 200_000) {
  const r = await admin.post('/products', { name: nome, cashPriceCents: cents, installmentPriceCents: cents + 20_000, maxInstallments: 6 });
  return corpo<{ id: string; name: string }>(r, 201);
}

/** Cria e fecha o pedido (aplica a tag do vendedor). */
export async function fecharPedido(vendedor: Api, customerId: string, productId: string, condition: 'CASH' | 'INSTALLMENTS' = 'CASH') {
  const o = await corpo<{ id: string }>(await vendedor.post('/orders', { customerId, items: [{ productId, condition }] }), 201);
  const c = await vendedor.post(`/orders/${o.id}/close`, {});
  return corpo<{ id: string; number: number; status: string; totalCents: number; formUrl: string | null }>(c, 200);
}

export async function pagar(caixa: Api, orderId: string, amountCents: number, extra: Record<string, unknown> = {}) {
  const receiptFileId = await enviarComprovante(caixa);
  return caixa.post(`/orders/${orderId}/payments`, {
    method: 'PIX',
    amountCents,
    installments: 1,
    receiptFileId,
    clientRequestId: crypto.randomUUID(),
    confirmDuplicate: true, // valores iguais em poucos minutos são comuns entre os cenários
    ...extra,
  });
}
