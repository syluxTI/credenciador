import { maskDocument, type ErrorCode, type Paginated } from '@credenciador/shared';
import { lerBanco, type BancoLocal, type PedidoLocal, type UsuarioLocal } from './db';

/** Erro de um manipulador local, traduzido para ApiError pela camada de api.ts. */
export class ErroLocal extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: { path: string; message: string }[],
  ) {
    super(message);
    this.name = 'ErroLocal';
  }
}

export const naoEncontrado = (o = 'Registro') => new ErroLocal(404, 'NOT_FOUND', `${o} não encontrado.`);
export const semSessao = () => new ErroLocal(401, 'UNAUTHENTICATED', 'Sessão expirada. Entre novamente.');
export const semPermissao = () => new ErroLocal(403, 'FORBIDDEN', 'Você não tem acesso a esta ação.');
export const invalido = (msg: string, campo?: string) =>
  new ErroLocal(422, 'VALIDATION_ERROR', msg, campo ? [{ path: campo, message: msg }] : undefined);

export interface Contexto {
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  form: FormData | null;
}

export type Manipulador = (ctx: Contexto) => unknown;
export type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Rota = [Metodo, string, Manipulador];

// ── Identificadores ─────────────────────────────────────────────────────────
export function novoId(): string {
  return crypto.randomUUID();
}

export function agora(): string {
  return new Date().toISOString();
}

export function hoje(): string {
  return new Date().toISOString().slice(0, 10);
}

// ── Sessão ──────────────────────────────────────────────────────────────────
/** Pessoa logada; lança 401 quando não há sessão. */
export function exigirUsuario(): UsuarioLocal {
  const b = lerBanco();
  const u = b.usuarios.find((x) => x.id === b.usuarioAtual);
  if (!u) throw semSessao();
  return u;
}

export function usuarioAtual(): UsuarioLocal | null {
  const b = lerBanco();
  return b.usuarios.find((x) => x.id === b.usuarioAtual) ?? null;
}

/** Na vitrine qualquer pessoa da equipe enxerga tudo; a checagem fica registrada mas não bloqueia. */
export function temPerfil(u: UsuarioLocal, ...perfis: UsuarioLocal['roles']): boolean {
  return u.roles.some((r) => perfis.includes(r));
}

// ── Consultas ───────────────────────────────────────────────────────────────
export function pagina(query: Record<string, string>): { page: number; pageSize: number } {
  const page = Math.max(1, Number(query['page'] ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query['pageSize'] ?? 20) || 20));
  return { page, pageSize };
}

export function paginar<T>(itens: T[], query: Record<string, string>): Paginated<T> {
  const { page, pageSize } = pagina(query);
  const inicio = (page - 1) * pageSize;
  return {
    items: itens.slice(inicio, inicio + pageSize),
    page,
    pageSize,
    total: itens.length,
    totalPages: Math.max(1, Math.ceil(itens.length / pageSize)),
  };
}

/** Comparação tolerante usada nas buscas por nome, documento e telefone. */
export function combina(texto: string | null | undefined, termo: string | undefined): boolean {
  if (!termo) return true;
  if (!texto) return false;
  const limpa = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  return limpa(texto).includes(limpa(termo));
}

// ── Referências e rótulos ───────────────────────────────────────────────────
export function refPessoa(u: UsuarioLocal | undefined | null): { id: string; displayName: string } | null {
  return u ? { id: u.id, displayName: u.displayName } : null;
}

export function refEquipe(
  u: UsuarioLocal | undefined | null,
): { id: string; displayName: string; photoUrl: string | null } | null {
  return u ? { id: u.id, displayName: u.displayName, photoUrl: u.photoUrl } : null;
}

export function acharUsuario(b: BancoLocal, id: string | null): UsuarioLocal | undefined {
  return id ? b.usuarios.find((u) => u.id === id) : undefined;
}

export function refProduto(b: BancoLocal, productId: string) {
  const p = b.produtos.find((x) => x.id === productId);
  return {
    id: productId,
    name: p?.name ?? 'Produto',
    logoKey: p?.logoKey ?? null,
    logoUrl: p?.logoUrl ?? null,
    logoLightUrl: p?.logoLightUrl ?? null,
  };
}

/** "Vanguard" ou "Vanguard + 1": o rótulo curto usado em listas e avisos. */
export function rotuloItens(b: BancoLocal, pedido: PedidoLocal): string {
  const nomes = pedido.items.map((i) => b.produtos.find((p) => p.id === i.productId)?.name ?? 'Produto');
  if (nomes.length === 0) return 'Sem produto';
  const [primeiro, ...resto] = nomes;
  return resto.length > 0 ? `${primeiro!} + ${resto.length}` : primeiro!;
}

export function documentoMascarado(doc: string | null): string {
  return doc ? maskDocument(doc) : '—';
}

export function pagoDoPedido(b: BancoLocal, orderId: string): number {
  return b.pagamentos.filter((p) => p.orderId === orderId).reduce((s, p) => s + p.amountCents, 0);
}

/** Pedidos que contam para meta e ranking: pagos, menos estornos. */
export function pedidosPagos(b: BancoLocal): PedidoLocal[] {
  return b.pedidos.filter((p) => p.status === 'PAID' || p.status === 'CONTRACT_SIGNED');
}

export function totalPago(b: BancoLocal): number {
  return pedidosPagos(b).reduce((s, p) => s + p.totalCents - p.refundedCents, 0);
}

/** Filtro de período das telas de relatório, usando os dias do evento. */
export function dentroDoPeriodo(b: BancoLocal, iso: string | null, period: string | undefined): boolean {
  if (!iso || !period || period === 'ALL') return true;
  const dia = iso.slice(0, 10);
  const [d1, d2] = b.evento.days;
  if (period === 'DAY1') return dia === d1;
  if (period === 'DAY2') return dia === d2;
  if (period === 'POST') return Boolean(d2) && dia > d2!;
  return true;
}
