import {
  PAYMENT_CONDITION_LABELS,
  type DateRange,
  type PaymentCondition,
} from '@credenciador/shared';
import type { DbClient } from '../../infra/prisma/prisma.service.js';

/** Diferença (ms) entre o horário local do fuso e o UTC no instante dado. */
function zoneOffsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? '0');
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instante (UTC) em que o dia "AAAA-MM-DD" começa no fuso do evento. */
export function zonedDayStart(date: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - zoneOffsetMs(timeZone, new Date(guess));
  return new Date(guess - zoneOffsetMs(timeZone, new Date(first)));
}

/** Intervalo de datas do período (inclusivo) em instantes: gte (início de `from`) e lt (início do dia seguinte a `to`). */
export function rangeToInstants(range: DateRange, timeZone: string): { gte?: Date; lt?: Date } {
  const out: { gte?: Date; lt?: Date } = {};
  if (range.from) out.gte = zonedDayStart(range.from, timeZone);
  if (range.to) {
    const next = new Date(`${range.to}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    out.lt = zonedDayStart(next.toISOString().slice(0, 10), timeZone);
  }
  return out;
}

/** "14h31" no fuso do evento. */
export function formatHourMinute(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone })
    .format(at)
    .replace(':', 'h');
}

/** Trava a transação pelo participante (bloqueio de segundo vendedor). */
export async function lockCustomer(tx: DbClient, customerId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order-customer:${customerId}`}))`;
}

/** Trava a transação pelo produto (contagem de vagas ao fechar). */
export async function lockProduct(tx: DbClient, productId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order-product:${productId}`}))`;
}

/** Trava a linha do pedido até o fim da transação. */
export async function lockOrder(tx: DbClient, orderId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
}

interface LabelItem {
  condition: PaymentCondition;
  product: { name: string };
}

/** "Vanguard parcelado" · "2x Vanguard à vista, Iron à vista". */
export function itemsLabel(items: readonly LabelItem[]): string {
  const counts = new Map<string, { label: string; count: number }>();
  for (const item of items) {
    const label = `${item.product.name} ${PAYMENT_CONDITION_LABELS[item.condition].toLowerCase()}`;
    const entry = counts.get(label);
    if (entry) entry.count += 1;
    else counts.set(label, { label, count: 1 });
  }
  return [...counts.values()].map((entry) => (entry.count > 1 ? `${entry.count}x ${entry.label}` : entry.label)).join(', ');
}

/** "Vanguard" · "Vanguard e Iron" (nomes únicos, na ordem). */
export function productsLabel(items: readonly { product: { name: string } }[]): string {
  const names = [...new Set(items.map((item) => item.product.name))];
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1] as string}`;
}

/** Validade do link do formulário de fechamento: 7 dias depois do fechamento. */
export const FORM_VALIDITY_DAYS = 7;

export function formExpiryFrom(closedAt: Date): Date {
  return new Date(closedAt.getTime() + FORM_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
}

export interface InvoiceParty {
  name: string;
  document: string;
  company: boolean;
  email: string;
  phone: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Tomador da nota a partir das respostas do formulário: formato B2B atual (empresa + quem assina) ou, para envios
 * antigos, o formato anterior (billingTo). `null` quando não há formulário.
 */
export function readInvoiceParty(answers: unknown): InvoiceParty | null {
  if (!answers || typeof answers !== 'object') return null;
  const a = answers as Record<string, unknown>;
  if (a['company'] && typeof a['company'] === 'object') {
    const company = a['company'] as Record<string, unknown>;
    const rep = (a['representative'] ?? {}) as Record<string, unknown>;
    const address = (company['address'] ?? {}) as Record<string, unknown>;
    return {
      name: str(company['legalName']),
      document: str(company['document']),
      company: true,
      email: str(rep['email']),
      phone: str(rep['phone']),
      zipCode: str(address['zipCode']),
      street: str(address['street']),
      number: str(address['number']),
      complement: str(address['complement']),
      district: str(address['district']),
      city: str(address['city']),
      state: str(address['state']),
    };
  }
  const legacyCompany = a['billingTo'] === 'COMPANY';
  return {
    name: legacyCompany ? str(a['companyName']) : str(a['fullName']),
    document: legacyCompany ? str(a['companyDocument']) : str(a['document']),
    company: legacyCompany,
    email: str(a['email']),
    phone: str(a['phone']),
    zipCode: str(a['zipCode']),
    street: str(a['street']),
    number: str(a['number']),
    complement: str(a['complement']),
    district: str(a['district']),
    city: str(a['city']),
    state: str(a['state']),
  };
}
