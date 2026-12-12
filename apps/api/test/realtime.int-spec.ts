/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- o corpo das respostas do supertest é `any` */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { generateVAPIDKeys } from 'web-push';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymous, createEvent, createStaffUser, createTestApp, loginAs, type TestApp, type TestClient } from './helpers/index.js';
import { DomainEvents } from '../src/core/domain-events/domain-events.service.js';
import { NotificationService } from '../src/core/notifications/notification.service.js';
import { OrderFormTokenService } from '../src/core/order-form-token/order-form-token.service.js';
import { PushService } from '../src/infra/push/push.service.js';
import { AccessLogService } from '../src/core/access-log/access-log.service.js';

/** Conexão SSE de verdade (HTTP), para provar cabeçalhos, filtro por destinatário e encerramento. */
function openStream(port: number, cookie: string): Promise<{ status: number; headers: http.IncomingHttpHeaders; chunks: string[]; closed: () => boolean; destroy: () => void }> {
  return new Promise((resolve, reject) => {
    const chunks: string[] = [];
    let closed = false;
    const req = http.get({ host: '127.0.0.1', port, path: '/api/v1/stream', headers: { cookie, accept: 'text/event-stream' } }, (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => chunks.push(chunk));
      res.on('close', () => (closed = true));
      resolve({ status: res.statusCode ?? 0, headers: res.headers, chunks, closed: () => closed, destroy: () => req.destroy() });
    });
    req.on('error', reject);
  });
}
const until = async (check: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timeout esperando condição');
    await new Promise((r) => setTimeout(r, 25));
  }
};

describe('tempo real (SSE), eventos de domínio, avisos e push', () => {
  let ctx: TestApp;
  let port: number;

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
    const server = await ctx.app.listen(0, '127.0.0.1');
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    await ctx.close();
  });

  async function connect(roles: Parameters<typeof createStaffUser>[1]) {
    const person = await createStaffUser(ctx, roles);
    const login = await anonymous(ctx).post('/auth/login').send({ identifier: person.user.email, password: person.password }).expect(200);
    const cookie = ((login.headers['set-cookie'] as unknown as string[])[0] as string).split(';')[0] as string;
    const stream = await openStream(port, cookie);
    await until(() => stream.chunks.join('').includes('conectado'));
    return { person, cookie, stream };
  }

  it('GET /stream: anônimo 401; logado recebe text/event-stream sem buffer, com retry e comentário inicial', async () => {
    await anonymous(ctx).get('/stream').expect(401);
    const { stream } = await connect('SELLER');
    expect(stream.status).toBe(200);
    expect(stream.headers['content-type']).toContain('text/event-stream');
    expect(stream.headers['cache-control']).toContain('no-cache');
    expect(stream.headers['x-accel-buffering']).toBe('no');
    await until(() => stream.chunks.join('').includes('retry: 5000'));
    stream.destroy();
  });

  it('só os perfis do contrato: PUSH de evento chega a quem é destinatário e a mais ninguém (roles, userIds, all)', async () => {
    const seller = await connect('SELLER');
    const cashier = await connect('CASHIER');
    const admin = await connect('ADMIN');
    const payload = {
      orderId: randomUUID(), number: 1, status: 'CLOSED' as const, sellerId: seller.person.user.id,
      customerId: randomUUID(), customerName: 'Cliente', totalCents: 1000, updatedAt: new Date().toISOString(),
    };
    ctx.realtime.publish('pedido:atualizado', payload, { roles: ['CASHIER', 'ADMIN'], userIds: [seller.person.user.id] });
    await until(() => [seller, cashier, admin].every((c) => c.stream.chunks.join('').includes('event: pedido:atualizado')));
    const text = seller.stream.chunks.join('');
    expect(text).toContain(`event: pedido:atualizado\ndata: ${JSON.stringify(payload)}\n\n`);

    const other = await connect('CREDENTIALER');
    ctx.realtime.publish('meta:atualizada', { paidCents: 500, updatedAt: new Date().toISOString() }, { all: true });
    ctx.realtime.publish('checkin:novo', { eventDay: '2026-11-20', ticketId: randomUUID(), customerId: randomUUID(), name: 'A', category: 'VIP', tier: 'VIP', at: new Date().toISOString(), presentToday: 1 }, { roles: ['CHECKIN' as never] });
    await until(() => other.stream.chunks.join('').includes('event: meta:atualizada'));
    expect(other.stream.chunks.join('')).not.toContain('event: pedido:atualizado');
    // perfil inexistente não casa com ninguém
    expect(seller.stream.chunks.join('')).not.toContain('event: checkin:novo');
    for (const c of [seller, cashier, admin, other]) c.stream.destroy();
  });

  it('payload fora do contrato é descartado (nunca sai lixo para o cliente)', async () => {
    const { person, stream } = await connect('SELLER');
    ctx.realtime.publish('meta:atualizada', { paidCents: 'muito' } as never, { userIds: [person.user.id] });
    ctx.realtime.publish('meta:atualizada', { paidCents: 1, updatedAt: new Date().toISOString() }, { userIds: [person.user.id] });
    await until(() => stream.chunks.join('').includes('"paidCents":1'));
    expect(stream.chunks.join('')).not.toContain('muito');
    stream.destroy();
  });

  it('logout encerra o stream da sessão; bloqueio avisa sessao:encerrada e fecha na hora', async () => {
    const a = await connect('SELLER');
    const login = await anonymous(ctx).post('/auth/login').send({ identifier: a.person.user.email, password: a.person.password }).expect(200);
    const csrf = login.body.csrfToken as string;
    const cookie2 = ((login.headers['set-cookie'] as unknown as string[])[0] as string).split(';')[0] as string;
    await anonymous(ctx).post('/auth/logout').set('Cookie', cookie2).set('X-CSRF-Token', csrf).expect(204);
    expect(a.stream.closed()).toBe(false); // outra sessão da mesma pessoa continua

    const b = await connect('CASHIER');
    const admin = await createStaffUser(ctx, 'ADMIN');
    const adminClient: TestClient = await loginAs(ctx, { identifier: admin.user.email, password: admin.password });
    await adminClient.post(`/users/${b.person.user.id}/block`).expect(200);
    await until(() => b.stream.chunks.join('').includes('event: sessao:encerrada'));
    expect(b.stream.chunks.join('')).toContain('"reason":"BLOCKED"');
    await until(() => b.stream.closed());
    a.stream.destroy();
  });

  it('DomainEvents: ouvintes isolados (erro de um não derruba nem atrasa o emissor); on devolve o cancelamento', async () => {
    const events = ctx.app.get(DomainEvents);
    const seen: string[] = [];
    const off = events.on('sale.paid', ({ orderId }) => void seen.push(orderId));
    events.on('sale.paid', () => {
      throw new Error('ouvinte quebrado');
    });
    events.on('sale.paid', async () => Promise.reject(new Error('ouvinte assíncrono quebrado')));
    events.emit('sale.paid', { eventId: 'e', orderId: 'o1' });
    expect(seen).toEqual([]); // assíncrono: o emissor não espera
    await until(() => seen.length === 1);
    off();
    events.emit('sale.paid', { eventId: 'e', orderId: 'o2' });
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toEqual(['o1']);
  });

  describe('NotificationService', () => {
    it('notify grava em notices e entrega aviso:novo por SSE só aos destinatários; metadados viram strings', async () => {
      const notifications = ctx.app.get(NotificationService);
      const seller = await connect('SELLER');
      const credentialer = await connect('CREDENTIALER');
      const { id } = await notifications.notify({
        kind: 'FORM_FILLED',
        body: 'Cliente preencheu o formulário do pedido 12',
        targetUserIds: [seller.person.user.id],
        metadata: { orderId: 'abc' },
        url: '/pedidos/abc',
      });
      await until(() => seller.stream.chunks.join('').includes('event: aviso:novo'));
      const data = seller.stream.chunks.join('').split('event: aviso:novo\ndata: ')[1]?.split('\n')[0] as string;
      const notice = JSON.parse(data).notice;
      expect(notice).toMatchObject({ id, kind: 'FORM_FILLED', read: false, metadata: { orderId: 'abc' } });
      expect(notice.metadata.url).toBeUndefined(); // a URL do push não vaza para o item
      await new Promise((r) => setTimeout(r, 100));
      expect(credentialer.stream.chunks.join('')).not.toContain('aviso:novo');
      const row = await ctx.prisma.notice.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ kind: 'FORM_FILLED', sentAt: expect.any(Date), targetUserIds: [seller.person.user.id] });
      seller.stream.destroy();
      credentialer.stream.destroy();
    });

    it('com `tx` só grava (entrega depois do commit com deliver); rollback não avisa ninguém', async () => {
      const notifications = ctx.app.get(NotificationService);
      const { person, stream } = await connect('SELLER');
      await expect(
        ctx.prisma.$transaction(async (tx) => {
          await notifications.notify({ kind: 'SALE', body: 'Venda que deu rollback', targetUserIds: [person.user.id] }, tx);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await ctx.prisma.notice.count({ where: { body: 'Venda que deu rollback' } })).toBe(0);

      let noticeId = '';
      await ctx.prisma.$transaction(async (tx) => {
        noticeId = (await notifications.notify({ kind: 'SALE', body: 'Venda confirmada', targetUserIds: [person.user.id] }, tx)).id;
      });
      await new Promise((r) => setTimeout(r, 100));
      expect(stream.chunks.join('')).not.toContain('Venda confirmada'); // ainda não entregue
      await notifications.deliver(noticeId);
      await until(() => stream.chunks.join('').includes('Venda confirmada'));
      stream.destroy();
    });

    it('público por perfil (audienceRoles) ou toda a equipe ATIVA (bloqueados e desativados não recebem)', async () => {
      const notifications = ctx.app.get(NotificationService);
      const cashier = await connect('CASHIER');
      const seller = await connect('SELLER');
      await notifications.notify({ kind: 'ANNOUNCEMENT', title: 'Anderson', body: 'Só o caixa', audienceRoles: ['CASHIER'] });
      await until(() => cashier.stream.chunks.join('').includes('Só o caixa'));
      await new Promise((r) => setTimeout(r, 80));
      expect(seller.stream.chunks.join('')).not.toContain('Só o caixa');
      await notifications.notify({ kind: 'ANNOUNCEMENT', body: 'Para todos' });
      await until(() => seller.stream.chunks.join('').includes('Para todos') && cashier.stream.chunks.join('').includes('Para todos'));
      cashier.stream.destroy();
      seller.stream.destroy();
    });

    it('agendado (scheduledFor) só grava: sent_at nulo, sem entrega', async () => {
      const notifications = ctx.app.get(NotificationService);
      const { stream } = await connect('SELLER');
      const { id } = await notifications.notify({ kind: 'ANNOUNCEMENT', body: 'Agendado para depois', scheduledFor: new Date(Date.now() + 3_600_000) });
      expect((await ctx.prisma.notice.findUniqueOrThrow({ where: { id } })).sentAt).toBeNull();
      await new Promise((r) => setTimeout(r, 100));
      expect(stream.chunks.join('')).not.toContain('Agendado para depois');
      stream.destroy();
    });
  });

  describe('Web Push', () => {
    it('sem VAPID: desligado sem erro (config enabled=false, inscrição 409 PUSH_DISABLED, envio é no-op)', async () => {
      const push = ctx.app.get(PushService);
      expect(push.enabled).toBe(false);
      await expect(push.sendToUsers(['x'], { title: 'Mirante', body: 'oi', kind: 'SYSTEM', url: '/avisos' })).resolves.toEqual({ sent: 0, removed: 0 });
      const person = await createStaffUser(ctx, 'SELLER');
      const client = await loginAs(ctx, { identifier: person.user.email, password: person.password });
      expect((await client.get('/push/config').expect(200)).body).toEqual({ enabled: false, publicKey: null });
      const res = await client.post('/push/subscriptions').send({ endpoint: 'https://push.exemplo.test/abc', keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(12) } });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PUSH_DISABLED');
    });

    it('com VAPID: config expõe só a chave pública; inscrição é registrada (e transferida), remoção só da própria', async () => {
      const keys = generateVAPIDKeys();
      const app = await createTestApp({ VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: 'mailto:contato@exemplo.test' });
      try {
        await createEvent(app);
        const a = await createStaffUser(app, 'SELLER');
        const b = await createStaffUser(app, 'CASHIER');
        const ca = await loginAs(app, { identifier: a.user.email, password: a.password });
        const cb = await loginAs(app, { identifier: b.user.email, password: b.password });
        const cfg = await ca.get('/push/config').expect(200);
        expect(cfg.body).toEqual({ enabled: true, publicKey: keys.publicKey });
        expect(JSON.stringify(cfg.body)).not.toContain(keys.privateKey);
        const sub = { endpoint: 'https://push.exemplo.test/dev1', keys: { p256dh: 'p'.repeat(20), auth: 'a'.repeat(12) } };
        const created = await ca.post('/push/subscriptions').send(sub).expect(201);
        expect(created.body.id).toBeTruthy();
        expect((await ca.post('/push/subscriptions').send({ ...sub, endpoint: 'http://inseguro.test/x' })).status).toBe(422);
        // o mesmo aparelho entra com outra pessoa: a inscrição muda de dono (não duplica)
        await cb.post('/push/subscriptions').send(sub).expect(201);
        expect(await app.prisma.pushSubscription.count()).toBe(1);
        expect((await app.prisma.pushSubscription.findFirstOrThrow()).userId).toBe(b.user.id);
        await ca.post('/push/subscriptions/remove').send({ endpoint: sub.endpoint }).expect(204); // não é dela: nada some
        expect(await app.prisma.pushSubscription.count()).toBe(1);
        await cb.post('/push/subscriptions/remove').send({ endpoint: sub.endpoint }).expect(204);
        expect(await app.prisma.pushSubscription.count()).toBe(0);
      } finally {
        await app.close();
      }
    });
  });

  it('OrderFormTokenService: 160 bits re-derivável; o banco guarda só nonce e hash; URL com token no fragmento', () => {
    const tokens = ctx.app.get(OrderFormTokenService);
    const orderId = randomUUID();
    const { nonce, tokenHash } = tokens.issue(orderId);
    const token = tokens.tokenFor(orderId, nonce);
    expect(Buffer.from(token, 'base64url')).toHaveLength(20);
    expect(tokens.hashToken(token)).toBe(tokenHash);
    expect(tokens.tokenFor(orderId, nonce)).toBe(token); // re-derivável
    expect(tokens.tokenFor(randomUUID(), nonce)).not.toBe(token); // preso ao pedido
    expect(tokens.issue(orderId).tokenHash).not.toBe(tokenHash); // nonce novo, token novo
    expect(tokens.urlFor(orderId, nonce)).toBe(`http://app.test/formulario#${token}`);
  });

  it('AccessLogService.touch: uma escrita por pessoa/dia; o último acesso só renova depois de 10 minutos', async () => {
    const log = ctx.app.get(AccessLogService);
    const { user } = await createStaffUser(ctx, 'SELLER');
    const t0 = new Date('2026-11-20T15:00:00Z');
    await log.touch(user.id, 'Chrome em Android', t0);
    await log.touch(user.id, 'Outro', new Date(t0.getTime() + 60_000));
    let rows = await ctx.prisma.staffAccessDay.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ device: 'Chrome em Android' });
    expect(rows[0]?.lastSeenAt.getTime()).toBe(t0.getTime());
    await log.touch(user.id, 'Chrome em Android', new Date(t0.getTime() + 11 * 60_000));
    rows = await ctx.prisma.staffAccessDay.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.firstSeenAt.getTime()).toBe(t0.getTime());
    expect(rows[0]?.lastSeenAt.getTime()).toBe(t0.getTime() + 11 * 60_000);
    // dia seguinte (fuso do evento): nova linha. 02h59 UTC de 21/11 ainda é 20/11 em Brasília (UTC-3)
    await log.touch(user.id, 'Chrome', new Date('2026-11-21T02:59:00Z'));
    expect(await ctx.prisma.staffAccessDay.count({ where: { userId: user.id } })).toBe(1);
    await log.touch(user.id, 'Chrome', new Date('2026-11-21T12:00:00Z'));
    const days = (await ctx.prisma.staffAccessDay.findMany({ where: { userId: user.id }, orderBy: { day: 'asc' } })).map((r) => r.day.toISOString().slice(0, 10));
    expect(days).toEqual(['2026-11-20', '2026-11-21']);
  });
});
