/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, type TestClient } from '../helpers/index.js';
import { createSalesWorld, newCustomer, openOrder, type SalesWorld } from '../orders/sales-fixtures.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n%fake\n');

describe('logo do produto por upload', () => {
  let w: SalesWorld;
  beforeAll(async () => {
    w = await createSalesWorld();
  });
  afterAll(async () => {
    await w.ctx.close();
  });

  const upload = (client: TestClient, buffer: Buffer, purpose = 'PRODUCT_LOGO') =>
    client.post('/files').field('purpose', purpose).attach('file', buffer, { filename: 'logo.png', contentType: 'application/octet-stream' });

  it('envio: ADMIN ok; vendedor 403; PDF 422', async () => {
    const ok = await upload(w.admin.client, PNG).expect(201);
    expect(ok.body).toMatchObject({ purpose: 'PRODUCT_LOGO', mimeType: 'image/png' });
    await upload(w.anna.client, PNG).expect(403);
    const pdf = await upload(w.admin.client, PDF).expect(422);
    expect(pdf.body.message).toBe('Envie o logo em PNG, JPEG ou WebP.');
    await w.anna.client.get(`/files/${ok.body.id}`).expect(200);
  });

  it('produto: cria e edita com logoFileId, remove com null, recusa outro purpose', async () => {
    const logo = (await upload(w.admin.client, PNG).expect(201)).body;
    const created = await w.admin.client.post('/products').send({ name: 'Com Logo', cashPriceCents: 5000, logoFileId: logo.id }).expect(201);
    expect(created.body).toMatchObject({ logoFileId: logo.id, logoUrl: `/api/v1/product-logos/${logo.id}` });

    const receipt = (await upload(w.admin.client, PNG, 'PAYMENT_RECEIPT').expect(201)).body;
    const bad = await w.admin.client.patch(`/products/${created.body.id}`).send({ logoFileId: receipt.id }).expect(422);
    expect(bad.body.message).toBe('Logo inválido; envie a imagem de novo.');
    await w.admin.client.post('/products').send({ name: 'Logo Ruim', cashPriceCents: 5000, logoFileId: receipt.id }).expect(422);

    const removed = await w.admin.client.patch(`/products/${created.body.id}`).send({ logoFileId: null }).expect(200);
    expect(removed.body).toMatchObject({ logoFileId: null, logoUrl: null });
    const back = await w.admin.client.patch(`/products/${created.body.id}`).send({ logoFileId: logo.id }).expect(200);
    expect(back.body.logoUrl).toBe(`/api/v1/product-logos/${logo.id}`);
    const audit = await w.ctx.prisma.auditLog.findFirst({ where: { action: 'product.updated', entityId: created.body.id }, orderBy: { occurredAt: 'desc' } });
    expect((audit?.metadata as { fields: string[] }).fields).toContain('logoFileId');
  });

  it('GET /product-logos/:id é público com cabeçalhos de cache; outro purpose = 404', async () => {
    const logo = (await upload(w.admin.client, PNG).expect(201)).body;
    const res = await anonymous(w.ctx).get(`/product-logos/${logo.id}`).expect(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-disposition']).toBe('inline');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['etag']).toBe(`"${logo.sha256}"`);
    const receipt = (await upload(w.admin.client, PNG, 'PAYMENT_RECEIPT').expect(201)).body;
    await anonymous(w.ctx).get(`/product-logos/${receipt.id}`).expect(404);
    await anonymous(w.ctx).get('/product-logos/nao-e-uuid').expect(404);
  });

  it('productRef dos pedidos traz logoUrl', async () => {
    const logo = (await upload(w.admin.client, PNG).expect(201)).body;
    await w.admin.client.patch(`/products/${w.product.id}`).send({ logoFileId: logo.id }).expect(200);
    const customer = await newCustomer(w);
    await openOrder(w.anna, customer.id, [{ productId: w.product.id, condition: 'CASH' }]);
    const res = await w.anna.client.get('/orders').expect(200);
    expect(res.body.items[0].products[0].logoUrl).toBe(`/api/v1/product-logos/${logo.id}`);
  });

  it('logo claro: grava, aparece em /products e nos pedidos, id inválido 422, null remove', async () => {
    const dark = (await upload(w.admin.client, PNG).expect(201)).body;
    const light = (await upload(w.admin.client, PNG).expect(201)).body;
    const created = await w.admin.client.post('/products').send({ name: 'Logo Claro', cashPriceCents: 5000, logoFileId: dark.id, logoLightFileId: light.id }).expect(201);
    expect(created.body).toMatchObject({ logoLightFileId: light.id, logoLightUrl: `/api/v1/product-logos/${light.id}` });
    const list = await w.admin.client.get('/products').expect(200);
    const found = (list.body.items ?? list.body).find((p: { id: string }) => p.id === created.body.id);
    expect(found.logoLightUrl).toBe(`/api/v1/product-logos/${light.id}`);
    await anonymous(w.ctx).get(`/product-logos/${light.id}`).expect(200);

    const receipt = (await upload(w.admin.client, PNG, 'PAYMENT_RECEIPT').expect(201)).body;
    const bad = await w.admin.client.patch(`/products/${created.body.id}`).send({ logoLightFileId: receipt.id }).expect(422);
    expect(bad.body.message).toBe('Logo inválido; envie a imagem de novo.');

    await w.admin.client.patch(`/products/${w.product.id}`).send({ logoLightFileId: light.id }).expect(200);
    const customer = await newCustomer(w);
    await openOrder(w.anna, customer.id, [{ productId: w.product.id, condition: 'CASH' }]);
    const orders = await w.anna.client.get('/orders').expect(200);
    expect(orders.body.items[0].products[0].logoLightUrl).toBe(`/api/v1/product-logos/${light.id}`);

    const removed = await w.admin.client.patch(`/products/${created.body.id}`).send({ logoLightFileId: null }).expect(200);
    expect(removed.body).toMatchObject({ logoLightFileId: null, logoLightUrl: null });
    const audit = await w.ctx.prisma.auditLog.findFirst({ where: { action: 'product.updated', entityId: created.body.id }, orderBy: { occurredAt: 'desc' } });
    expect((audit?.metadata as { fields: string[] }).fields).toContain('logoLightFileId');
  });
});
