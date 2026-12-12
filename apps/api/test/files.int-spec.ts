/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- o corpo das respostas do supertest é `any` */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  anonymous,
  createCustomer,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from './helpers/index.js';
import { FilesService } from '../src/modules/files/files.service.js';
import { OrderAccessPolicy } from '../src/core/access/order-access.policy.js';
import { TeamScope } from '../src/core/access/team-scope.service.js';
import type { AuthUser } from '../src/common/auth/auth.types.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);
const PDF = Buffer.from('%PDF-1.4\n%fake\n');

describe('arquivos no banco: envio, tipo pelo conteúdo, limites e permissão por finalidade', () => {
  let ctx: TestApp;
  let files: FilesService;
  const people: Record<string, { client: TestClient; id: string }> = {};

  beforeAll(async () => {
    ctx = await createTestApp({ FILE_MAX_BYTES: '4096' });
    files = ctx.app.get(FilesService);
    await createEvent(ctx);
    const leader = await createStaffUser(ctx, 'LEADER');
    const seller = await createStaffUser(ctx, 'SELLER', { leaderId: leader.user.id });
    const stranger = await createStaffUser(ctx, 'SELLER');
    const cashier = await createStaffUser(ctx, 'CASHIER');
    const admin = await createStaffUser(ctx, 'ADMIN');
    const credentialer = await createStaffUser(ctx, 'CREDENTIALER');
    for (const [name, p] of Object.entries({ leader, seller, stranger, cashier, admin, credentialer })) {
      people[name] = { client: await loginAs(ctx, { identifier: p.user.email, password: p.password }), id: p.user.id };
    }
  });
  afterAll(async () => {
    await ctx.close();
  });

  const upload = (who: string, buffer: Buffer, purpose = 'PAYMENT_RECEIPT', name = 'comprovante.png') =>
    (people[who] as { client: TestClient }).client
      .post('/files')
      .field('purpose', purpose)
      .attach('file', buffer, { filename: name, contentType: 'application/octet-stream' });

  it('POST /files: guarda no banco (bytea) com sha256, tipo pelo conteúdo e URL relativa', async () => {
    const res = await upload('seller', PNG).expect(201);
    expect(res.body).toMatchObject({ purpose: 'PAYMENT_RECEIPT', mimeType: 'image/png', sizeBytes: PNG.length, url: `/api/v1/files/${res.body.id}` });
    expect(res.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    const row = await ctx.prisma.storedFile.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(Buffer.from(row.content).equals(PNG)).toBe(true);
    expect(row.uploadedById).toBe(people['seller']?.id);
    for (const [buffer, mime] of [[JPEG, 'image/jpeg'], [WEBP, 'image/webp'], [PDF, 'application/pdf']] as const) {
      expect((await upload('seller', buffer).expect(201)).body.mimeType).toBe(mime);
    }
  });

  it('o tipo vem da ASSINATURA, não da extensão: HTML/SVG/EXE com nome .png é recusado (415)', async () => {
    for (const bad of [Buffer.from('<html><script>alert(1)</script></html>'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from('MZ\x90\x00')]) {
      const res = await upload('seller', bad, 'PAYMENT_RECEIPT', 'foto.png').expect(415);
      expect(res.body.code).toBe('FILE_TYPE_NOT_ALLOWED');
    }
    expect((await upload('seller', Buffer.alloc(0)).expect(422)).body.code).toBe('VALIDATION_ERROR');
  });

  it('limite de tamanho (FILE_MAX_BYTES): acima, 413 FILE_TOO_LARGE', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(5000)]);
    const res = await upload('seller', big).expect(413);
    expect(res.body.code).toBe('FILE_TOO_LARGE');
  });

  it('mesmo arquivo da mesma pessoa e finalidade devolve o registro existente (fila offline); outra pessoa tem o seu', async () => {
    const buffer = Buffer.concat([PNG, Buffer.from('unico-1')]);
    const a = await upload('seller', buffer).expect(201);
    const b = await upload('seller', buffer).expect(201);
    expect(b.body.id).toBe(a.body.id);
    const c = await upload('stranger', buffer).expect(201);
    expect(c.body.id).not.toBe(a.body.id);
  });

  it('comprovante de ESTORNO só caixa e admin; finalidade desconhecida e USER_PHOTO por aqui são recusadas', async () => {
    expect((await upload('seller', PNG, 'REFUND_RECEIPT')).status).toBe(403);
    expect((await upload('cashier', PNG, 'REFUND_RECEIPT')).status).toBe(201);
    expect((await upload('admin', PNG, 'REFUND_RECEIPT')).status).toBe(201);
    expect((await upload('seller', PNG, 'USER_PHOTO')).status).toBe(422);
    expect((await upload('seller', PNG, 'QUALQUER')).status).toBe(422);
    expect((await people['seller']?.client.post('/files').field('purpose', 'PAYMENT_RECEIPT'))?.status).toBe(422); // sem arquivo
  });

  it('só CLIENT_DESK envia: credenciador 403, anônimo 401', async () => {
    expect((await upload('credentialer', PNG)).status).toBe(403);
    await anonymous(ctx).post('/files').expect(401);
  });

  it('GET /files/:id exige sessão; devolve o tipo do conteúdo, cache privado, ETag e 304; nosniff', async () => {
    const created = await upload('seller', Buffer.concat([PNG, Buffer.from('cache')])).expect(201);
    await anonymous(ctx).get(`/files/${created.body.id}`).expect(401);
    const res = await (people['seller'] as { client: TestClient }).client.get(created.body.url as string).expect(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, max-age=86400');
    expect(res.headers['etag']).toBe(`"${created.body.sha256}"`);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-disposition']).toBe('inline');
    const again = await (people['seller'] as { client: TestClient }).client.get(created.body.url as string).set('If-None-Match', res.headers['etag'] as string);
    expect(again.status).toBe(304);
  });

  describe('permissão por finalidade (sem permissão = 404, não revela existência)', () => {
    let receiptId: string;
    let refundId: string;
    let orderId: string;

    beforeAll(async () => {
      const event = await ctx.prisma.event.findFirstOrThrow({ where: { isDefault: true } });
      const customer = await createCustomer(ctx);
      const product = await ctx.prisma.product.create({ data: { eventId: event.id, name: `Produto ${randomUUID()}`, cashPriceCents: 100_000 } });
      const order = await ctx.prisma.order.create({
        data: {
          eventId: event.id,
          customerId: customer.id,
          channel: 'SELLER',
          status: 'PAID',
          sellerId: people['seller']?.id,
          createdById: people['seller']?.id as string,
          subtotalCents: 100_000,
          totalCents: 100_000,
          closedAt: new Date(),
          paidAt: new Date(),
          items: { create: [{ productId: product.id, condition: 'CASH', unitPriceCents: 100_000 }] },
        },
      });
      orderId = order.id;
      const receipt = (await upload('cashier', Buffer.concat([PNG, Buffer.from('recibo')])).expect(201)).body;
      receiptId = receipt.id;
      await ctx.prisma.payment.create({
        data: { orderId, method: 'PIX', amountCents: 100_000, receiptFileId: receiptId, registeredById: people['cashier']?.id as string, clientRequestId: randomUUID() },
      });
      const refund = (await upload('cashier', Buffer.concat([PNG, Buffer.from('estorno')]), 'REFUND_RECEIPT').expect(201)).body;
      refundId = refund.id;
      await ctx.prisma.cancellationRequest.create({
        data: { orderId, kind: 'PARTIAL', reason: 'Motivo de teste', refundCents: 1000, requestedById: people['seller']?.id as string, refundReceiptFileId: refundId },
      });
    });

    it('comprovante: o vendedor do pedido, o líder do time, o caixa e o admin veem; outro vendedor e o credenciador não', async () => {
      for (const who of ['seller', 'leader', 'cashier', 'admin']) {
        expect(((await (people[who] as { client: TestClient }).client.get(`/files/${receiptId}`)).status), who).toBe(200);
      }
      for (const who of ['stranger', 'credentialer']) {
        expect(((await (people[who] as { client: TestClient }).client.get(`/files/${receiptId}`)).status), who).toBe(404);
      }
    });

    it('comprovante de estorno: mesma regra do pedido', async () => {
      for (const who of ['seller', 'leader', 'cashier', 'admin']) {
        expect((await (people[who] as { client: TestClient }).client.get(`/files/${refundId}`)).status, who).toBe(200);
      }
      expect((await (people['stranger'] as { client: TestClient }).client.get(`/files/${refundId}`)).status).toBe(404);
    });

    it('a visualização de comprovante é auditada (file.receipt_viewed) com o pedido, sem o conteúdo', async () => {
      await (people['admin'] as { client: TestClient }).client.get(`/files/${receiptId}`).expect(200);
      const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'file.receipt_viewed', entityId: receiptId, actorUserId: people['admin']?.id } });
      expect(audit.metadata).toMatchObject({ purpose: 'PAYMENT_RECEIPT', orderId });
    });

    it('comprovante ainda sem pagamento: só quem enviou, o caixa e o admin', async () => {
      const loose = (await upload('seller', Buffer.concat([PNG, Buffer.from('solto')])).expect(201)).body.id as string;
      expect((await (people['seller'] as { client: TestClient }).client.get(`/files/${loose}`)).status).toBe(200);
      expect((await (people['admin'] as { client: TestClient }).client.get(`/files/${loose}`)).status).toBe(200);
      expect((await (people['cashier'] as { client: TestClient }).client.get(`/files/${loose}`)).status).toBe(200);
      expect((await (people['stranger'] as { client: TestClient }).client.get(`/files/${loose}`)).status).toBe(404);
      expect((await (people['leader'] as { client: TestClient }).client.get(`/files/${loose}`)).status).toBe(404);
    });

    it('assertUsableReceipt: serve ao registrar o pagamento (dono, finalidade e uso único)', async () => {
      const fresh = (await upload('seller', Buffer.concat([PNG, Buffer.from('novo')])).expect(201)).body.id as string;
      await expect(files.assertUsableReceipt(fresh, people['seller']?.id as string)).resolves.toBeUndefined();
      await expect(files.assertUsableReceipt(fresh, people['stranger']?.id as string)).rejects.toMatchObject({ code: 'RECEIPT_INVALID' });
      await expect(files.assertUsableReceipt(receiptId, people['cashier']?.id as string)).rejects.toMatchObject({ code: 'RECEIPT_INVALID' }); // já usado
      await expect(files.assertUsableReceipt(refundId, people['cashier']?.id as string)).rejects.toMatchObject({ code: 'RECEIPT_INVALID' }); // finalidade errada
      await expect(files.assertUsableReceipt(randomUUID(), people['seller']?.id as string)).rejects.toMatchObject({ code: 'RECEIPT_INVALID' });
    });
  });

  describe('foto de perfil (PUT /profile/photo)', () => {
    it('guarda, serve a toda a equipe e substitui apagando a anterior; DELETE volta às iniciais', async () => {
      const client = (people['stranger'] as { client: TestClient }).client;
      const first = await client.put('/profile/photo').attach('file', PNG, { filename: 'a.png' }).expect(200);
      const firstId = (first.body.photoUrl as string).split('/').pop() as string;
      expect((await (people['credentialer'] as { client: TestClient }).client.get(first.body.photoUrl as string)).status).toBe(200);
      const second = await client.put('/profile/photo').attach('file', Buffer.concat([JPEG, Buffer.from('2')]), { filename: 'b.jpg' }).expect(200);
      expect(second.body.photoUrl).not.toBe(first.body.photoUrl);
      expect(await ctx.prisma.storedFile.count({ where: { id: firstId } })).toBe(0);
      const removed = await client.delete('/profile/photo').expect(200);
      expect(removed.body.photoUrl).toBeNull();
      expect(await ctx.prisma.storedFile.count({ where: { purpose: 'USER_PHOTO', uploadedById: people['stranger']?.id } })).toBe(0);
    });

    it('foto não aceita PDF nem arquivo disfarçado; sem arquivo é 422', async () => {
      const client = (people['seller'] as { client: TestClient }).client;
      expect((await client.put('/profile/photo').attach('file', PDF, { filename: 'a.pdf' })).status).toBe(415);
      expect((await client.put('/profile/photo').attach('file', Buffer.from('<svg/>'), { filename: 'a.png' })).status).toBe(415);
      expect((await client.put('/profile/photo')).status).toBe(422);
    });
  });

  describe('OrderAccessPolicy e TeamScope', () => {
    const asUser = (id: string, roles: AuthUser['roles'], leaderId: string | null = null): AuthUser => ({
      id,
      roles,
      name: 'X',
      displayName: 'X',
      status: 'ACTIVE',
      mustChangePassword: false,
      leaderId,
    });

    it('canView: ADMIN e CASHIER veem tudo; SELLER só o próprio; LEADER o próprio e o do time', async () => {
      const policy = ctx.app.get(OrderAccessPolicy);
      const order = { sellerId: people['seller']?.id as string, createdById: people['seller']?.id as string };
      expect(await policy.canView(asUser(randomUUID(), ['ADMIN']), order)).toBe(true);
      expect(await policy.canView(asUser(randomUUID(), ['CASHIER']), order)).toBe(true);
      expect(await policy.canView(asUser(people['seller']?.id as string, ['SELLER']), order)).toBe(true);
      expect(await policy.canView(asUser(people['stranger']?.id as string, ['SELLER']), order)).toBe(false);
      expect(await policy.canView(asUser(people['leader']?.id as string, ['LEADER']), order)).toBe(true);
      expect(await policy.canView(asUser(randomUUID(), ['LEADER']), order)).toBe(false); // líder de outro time
      expect(await policy.canView(asUser(people['credentialer']?.id as string, ['CREDENTIALER']), order)).toBe(false);
    });

    it('canManage: ADMIN, dono (tag ou criador) e líder do time; caixa não mexe em pedido alheio', async () => {
      const policy = ctx.app.get(OrderAccessPolicy);
      const bySeller = { sellerId: people['seller']?.id as string, createdById: people['seller']?.id as string };
      expect(await policy.canManage(asUser(randomUUID(), ['ADMIN']), bySeller)).toBe(true);
      expect(await policy.canManage(asUser(people['seller']?.id as string, ['SELLER']), bySeller)).toBe(true);
      expect(await policy.canManage(asUser(people['leader']?.id as string, ['LEADER']), bySeller)).toBe(true);
      expect(await policy.canManage(asUser(people['cashier']?.id as string, ['CASHIER']), bySeller)).toBe(false);
      expect(await policy.canManage(asUser(people['stranger']?.id as string, ['SELLER']), bySeller)).toBe(false);
      // pedido criado pelo caixa (venda sem credenciamento, sem tag): o criador gerencia
      const direct = { sellerId: null, createdById: people['cashier']?.id as string };
      expect(await policy.canManage(asUser(people['cashier']?.id as string, ['CASHIER']), direct)).toBe(true);
      expect(await policy.canManage(asUser(people['seller']?.id as string, ['SELLER']), direct)).toBe(false);
    });

    it('TeamScope: membros pelo leader_id; sem o líder / com o líder; isMember', async () => {
      const team = ctx.app.get(TeamScope);
      const leaderId = people['leader']?.id as string;
      expect(await team.memberIds(leaderId)).toEqual([people['seller']?.id]);
      expect((await team.memberIdsWithLeader(leaderId)).sort()).toEqual([leaderId, people['seller']?.id as string].sort());
      expect(await team.isMember(leaderId, people['seller']?.id as string)).toBe(true);
      expect(await team.isMember(leaderId, people['stranger']?.id as string)).toBe(false);
    });
  });
});
