import { randomUUID } from 'node:crypto';
import { normalizeKey, normalizeSearchText, type Role } from '@credenciador/shared';
import { generateCpf } from '../../src/cli/document-generator.js';
import type {
  Customer,
  Event,
  Ticket,
  TicketCategory,
  TicketSource,
  TicketStatus,
  User,
} from '../../src/generated/prisma/client.js';
import type { TestApp } from './app.js';

/** Senha padrão das contas criadas pelas fábricas (passa na política de senha). */
export const DEFAULT_TEST_PASSWORD = 'Senha-Forte-Teste-2026!';

let sequence = 0;
const next = (): number => (sequence += 1);

/** Hash Argon2 por senha, em cache: gerar um por usuário deixaria a suíte lenta. */
const hashCache = new Map<string, string>();
async function hashPassword(ctx: TestApp, password: string): Promise<string> {
  let hash = hashCache.get(password);
  if (!hash) {
    hash = await ctx.passwords.hash(password);
    hashCache.set(password, hash);
  }
  return hash;
}

export async function createEvent(ctx: TestApp, overrides: Partial<Event> = {}): Promise<Event> {
  const n = next();
  return ctx.prisma.event.create({
    data: {
      slug: `evento-teste-${n}-${randomUUID().slice(0, 8)}`,
      name: `Evento de Teste ${n}`,
      isDefault: true,
      status: 'ACTIVE',
      ...overrides,
    },
  });
}

export async function createCategory(
  ctx: TestApp,
  event: Pick<Event, 'id'>,
  name = `Categoria ${next()}`,
): Promise<TicketCategory> {
  return ctx.prisma.ticketCategory.create({ data: { eventId: event.id, name, nameKey: normalizeKey(name) } });
}

export interface CreatedUser {
  user: User & { email: string };
  /** Senha em claro (só existe nos testes). */
  password: string;
}

let whatsappSeq = 0;

/**
 * Pessoa da equipe ATIVA com senha, CPF e WhatsApp válidos (entra por e-mail, CPF ou WhatsApp).
 * `roles` aceita um perfil ou vários.
 */
export async function createStaffUser(
  ctx: TestApp,
  roles: Role | Role[],
  overrides: Partial<User> & { password?: string } = {},
): Promise<CreatedUser> {
  const { password = DEFAULT_TEST_PASSWORD, ...rest } = overrides;
  const list = Array.isArray(roles) ? roles : [roles];
  const main = (list[0] as Role).toLowerCase();
  const n = next();
  const name = rest.name ?? (list.includes('ADMIN') ? `Administrador ${n}` : `Pessoa Teste ${n}`);
  const user = await ctx.prisma.user.create({
    data: {
      roles: list,
      status: 'ACTIVE',
      name,
      displayName: rest.displayName ?? `${name.split(' ')[0]} ${String.fromCharCode(64 + (n % 26 || 26))}.`,
      email: `${main}${n}@exemplo.test`,
      cpf: generateCpf(),
      whatsapp: `5511${(900_100_000 + (whatsappSeq += 1) + n * 1000).toString()}`,
      passwordHash: await hashPassword(ctx, password),
      ...rest,
    },
  });
  return { user: user as User & { email: string }, password };
}

export async function createCustomer(ctx: TestApp, overrides: Partial<Customer> = {}): Promise<Customer> {
  const n = next();
  const name = overrides.name === undefined ? `Cliente de Teste ${n}` : overrides.name;
  const document = overrides.document ?? generateCpf();
  const { address, ...rest } = overrides;
  return ctx.prisma.customer.create({
    data: {
      document,
      documentType: document.length === 11 ? 'CPF' : 'CNPJ',
      name,
      nameSearch: name ? normalizeSearchText(name) : '',
      email: `cliente${n}@exemplo.test`,
      phone: null,
      ...rest,
      ...(address ? { address } : {}),
    },
  });
}

export interface TicketOverrides {
  event?: Pick<Event, 'id'>;
  customer?: Pick<Customer, 'id'>;
  category?: Pick<TicketCategory, 'id'> | null;
  status?: TicketStatus;
  source?: TicketSource;
  /** true emite a credencial digital (QR + código) via TicketTokenService. */
  digital?: boolean;
  externalOrderId?: string | null;
  externalTicketId?: string | null;
}

export interface CreatedTicket {
  ticket: Ticket;
  customer: Customer;
  event: Event;
  /** Presente quando `digital: true` (e o ingresso não foi revogado antes da emissão). */
  credential: { qrPayload: string; shortCode: string } | null;
}

/** Cria o ingresso (e, se faltarem, o evento e o cliente). */
export async function createTicket(ctx: TestApp, overrides: TicketOverrides = {}): Promise<CreatedTicket> {
  const event =
    (overrides.event as Event | undefined) ??
    (await ctx.prisma.event.findFirst({ where: { isDefault: true } })) ??
    (await createEvent(ctx));
  const customer = (overrides.customer as Customer | undefined) ?? (await createCustomer(ctx));
  const status = overrides.status ?? 'PENDING';
  const created = await ctx.prisma.ticket.create({
    data: {
      eventId: event.id,
      customerId: customer.id,
      categoryId: overrides.category === undefined ? null : (overrides.category?.id ?? null),
      status,
      source: overrides.source ?? 'SPREADSHEET',
      externalOrderId: overrides.externalOrderId ?? null,
      externalTicketId: overrides.externalTicketId ?? null,
      validatedAt: status === 'VALIDATED' ? new Date() : null,
      revokedAt: status === 'REVOKED' ? new Date() : null,
      revokedReason: status === 'REVOKED' ? 'Revogado no teste' : null,
    },
  });
  let ticket = created;
  if (overrides.digital) {
    await ctx.prisma.$transaction((tx) => ctx.tickets.issue(tx, created.id));
    ticket = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: created.id } });
  }
  return {
    ticket,
    customer: customer,
    event: event,
    credential: overrides.digital ? ctx.tickets.present(ticket) : null,
  };
}
