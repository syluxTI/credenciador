/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { randomBytes, randomUUID } from 'node:crypto';
import type { Customer, Event, Product } from '../../src/generated/prisma/client.js';
import {
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type CreatedUser,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

/** Valores FICTÍCIOS de teste (o repositório é público: nada de preços reais). */
export const CASH_PRICE = 100_000;
export const INSTALLMENT_PRICE = 120_000;

export interface Person {
  user: CreatedUser['user'];
  client: TestClient;
}

export interface SalesWorld {
  ctx: TestApp;
  event: Event;
  product: Product;
  second: Product;
  admin: Person;
  leader: Person;
  /** Vendedores do time do líder. */
  anna: Person;
  bruno: Person;
  /** Vendedora de outro time (sem líder). */
  carla: Person;
  cashier: Person;
}

async function person(ctx: TestApp, roles: Parameters<typeof createStaffUser>[1], overrides: Parameters<typeof createStaffUser>[2] = {}): Promise<Person> {
  const created = await createStaffUser(ctx, roles, overrides);
  const client = await loginAs(ctx, { identifier: created.user.email, password: created.password });
  return { user: created.user, client };
}

export async function createSalesWorld(): Promise<SalesWorld> {
  const ctx = await createTestApp();
  const event = await createEvent(ctx, {
    days: [new Date('2026-11-20'), new Date('2026-11-21')],
    goalWindowStart: new Date('2026-11-20'),
    goalWindowEnd: new Date('2026-11-26'),
  });
  const product = await ctx.prisma.product.create({
    data: {
      eventId: event.id,
      name: 'Produto Alfa',
      logoKey: 'vanguard',
      cashPriceCents: CASH_PRICE,
      installmentPriceCents: INSTALLMENT_PRICE,
      maxInstallments: 10,
      seats: 3,
      sortOrder: 1,
    },
  });
  const second = await ctx.prisma.product.create({
    data: { eventId: event.id, name: 'Produto Beta', cashPriceCents: 50_000, sortOrder: 2 },
  });
  const admin = await person(ctx, 'ADMIN', { name: 'Admin Teste' });
  const leader = await person(ctx, 'LEADER', { name: 'Lidia Lider', displayName: 'Lidia L.' });
  const anna = await person(ctx, 'SELLER', { name: 'Anna Vendedora', displayName: 'Anna V.', leaderId: leader.user.id });
  const bruno = await person(ctx, 'SELLER', { name: 'Bruno Vendedor', displayName: 'Bruno V.', leaderId: leader.user.id });
  const carla = await person(ctx, 'SELLER', { name: 'Carla Vendedora', displayName: 'Carla V.' });
  const cashier = await person(ctx, 'CASHIER', { name: 'Caixa Teste', displayName: 'Caixa T.' });
  return { ctx, event, product, second, admin, leader, anna, bruno, carla, cashier };
}

export function newCustomer(world: SalesWorld, overrides: Partial<Customer> = {}): Promise<Customer> {
  return createCustomer(world.ctx, overrides);
}

/** Cria um pedido aberto pelo vendedor e devolve o corpo. */
export async function openOrder(
  seller: Person,
  customerId: string,
  items: Array<{ productId: string; condition: 'CASH' | 'INSTALLMENTS' }>,
): Promise<any> {
  const res = await seller.client.post('/orders').send({ customerId, items }).expect(201);
  return res.body;
}

/** Pedido já fechado com a tag do vendedor. */
export async function closedOrder(
  seller: Person,
  customerId: string,
  productId: string,
  condition: 'CASH' | 'INSTALLMENTS' = 'CASH',
): Promise<any> {
  const open = await openOrder(seller, customerId, [{ productId, condition }]);
  const res = await seller.client.post(`/orders/${open.id}/close`).expect(200);
  return res.body;
}

/** Comprovante (arquivo já guardado) enviado por `uploader`: cada um com conteúdo próprio. */
export async function createReceipt(world: SalesWorld, uploader: Person, purpose: 'PAYMENT_RECEIPT' | 'REFUND_RECEIPT' = 'PAYMENT_RECEIPT'): Promise<string> {
  const content = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(32)]);
  const file = await world.ctx.prisma.storedFile.create({
    data: {
      purpose,
      mimeType: 'image/png',
      sizeBytes: content.length,
      sha256: (await import('node:crypto')).createHash('sha256').update(content).digest('hex'),
      content: new Uint8Array(content),
      uploadedById: uploader.user.id,
    },
  });
  return file.id;
}

/** Registra um pagamento (corpo mínimo) e devolve a resposta supertest. */
export async function pay(
  world: SalesWorld,
  who: Person,
  orderId: string,
  amountCents: number,
  extra: Record<string, unknown> = {},
) {
  const receiptFileId = (extra['receiptFileId'] as string | undefined) ?? (await createReceipt(world, who));
  return who.client
    .post(`/orders/${orderId}/payments`)
    .send({ method: 'PIX', amountCents, clientRequestId: randomUUID(), receiptFileId, ...extra });
}

/** Aprova (como ADMIN) a aprovação de pagamento pendente do pedido. */
export async function approvePayment(world: SalesWorld, orderId: string): Promise<void> {
  const approval = await world.ctx.prisma.paymentApproval.findFirstOrThrow({ where: { orderId, status: 'PENDING' } });
  await world.admin.client.post(`/approvals/payments/${approval.id}/decision`).send({ approve: true }).expect(200);
}

/** Pedido quitado pelo CAIXA: vai direto para PAID (conta na meta e no ranking, sem aprovação do líder). */
export async function paidOrder(world: SalesWorld, seller: Person, customerId: string, productId = world.product.id): Promise<any> {
  const order = await closedOrder(seller, customerId, productId);
  await pay(world, world.cashier, order.id, order.totalCents, { confirmDuplicate: true }).then((res) => {
    if (res.status !== 201) throw new Error(`pagamento falhou: ${res.status} ${JSON.stringify(res.body)}`);
  });
  return order;
}
