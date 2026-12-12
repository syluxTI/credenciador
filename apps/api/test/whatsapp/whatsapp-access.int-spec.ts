/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- corpo das respostas do supertest é `any` */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StaffAccessService } from '../../src/modules/whatsapp/staff-access.service.js';
import { anonymous, createEvent, createStaffUser, createTestApp, loginAs, type TestApp, type TestClient } from '../helpers/index.js';

const TOKEN = 'token-secreto-da-instancia-9876';

interface Received {
  path: string;
  token: string | undefined;
  body: any;
}

/** Servidor falso da uazapi. `mode` controla a resposta do /send/text. */
function startFake() {
  const received: Received[] = [];
  const state = { mode: 'ok' as 'ok' | 'unauthorized' | 'slow' | 'bad', connected: true };
  const server: Server = createServer((req: IncomingMessage, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += String(chunk)));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      received.push({ path: req.url ?? '', token: req.headers['token'] as string | undefined, body });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/instance/status') {
        res.end(JSON.stringify({ instance: { status: state.connected ? 'connected' : 'disconnected' }, status: { connected: state.connected, loggedIn: state.connected } }));
        return;
      }
      if (state.mode === 'unauthorized') {
        res.statusCode = 401;
        res.end(JSON.stringify({ error: 'Invalid token' }));
      } else if (state.mode === 'bad') {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Número 5521999998888 inválido em https://x.test/y' }));
      } else if (state.mode === 'slow') {
        return; // nunca responde: a API estoura o tempo (reduzido no teste)
      } else {
        res.end(JSON.stringify({ id: 'abc' }));
      }
    });
  });
  return new Promise<{ url: string; received: Received[]; state: typeof state; close: () => Promise<void> }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        received,
        state,
        close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
      });
    });
  });
}

describe('acesso da equipe pelo WhatsApp (uazapi falsa)', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let fake: Awaited<ReturnType<typeof startFake>>;
  let access: StaffAccessService;

  beforeAll(async () => {
    fake = await startFake();
    ctx = await createTestApp({ WHATSAPP_SEND_INTERVAL_MIN_MS: '0', WHATSAPP_SEND_INTERVAL_MAX_MS: '0' });
    await createEvent(ctx);
    access = ctx.app.get(StaffAccessService, { strict: false });
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
  });
  afterAll(async () => {
    await ctx.close();
    await fake.close();
  });
  beforeEach(async () => {
    fake.received.length = 0;
    fake.state.mode = 'ok';
    fake.state.connected = true;
    await ctx.prisma.staffAccessMessage.deleteMany();
  });

  const sends = () => fake.received.filter((r) => r.path === '/send/text');
  const person = (over: Record<string, unknown> = {}) => {
    const status = (over['status'] as string | undefined) ?? 'INVITED';
    const extra =
      status === 'INVITED' ? { passwordHash: null } : status === 'BLOCKED' ? { blockedAt: new Date() } : status === 'DEACTIVATED' ? { deactivatedAt: new Date() } : {};
    return createStaffUser(ctx, 'SELLER', { status: 'INVITED', lastLoginAt: null, ...extra, ...over } as never);
  };

  it('sem conexão: GET unconfigured, envio 409 WHATSAPP_NOT_CONFIGURED e não-admin 403', async () => {
    const res = await admin.get('/whatsapp/connection').expect(200);
    expect(res.body).toMatchObject({ configured: false, state: 'unconfigured', source: null });
    const p = await person();
    const err = await admin.post(`/users/${p.user.id}/access-message`).expect(409);
    expect(err.body.code).toBe('WHATSAPP_NOT_CONFIGURED');

    await anonymous(ctx).get('/whatsapp/connection').expect(401);
    const seller = await createStaffUser(ctx, 'SELLER');
    const client = await loginAs(ctx, { identifier: seller.user.email, password: seller.password });
    for (const [method, path] of [
      ['get', '/whatsapp/connection'],
      ['put', '/whatsapp/connection'],
      ['delete', '/whatsapp/connection'],
      ['get', '/users/access-messages'],
      ['post', '/users/access-messages/bulk'],
      ['post', '/users/access-messages/cancel'],
      ['post', `/users/${p.user.id}/access-message`],
    ] as const) {
      expect((await client[method](path)).status, `${method} ${path}`).toBe(403);
    }
  });

  it('salva e testa a conexão: token não volta, fica cifrado, vazio mantém, valida URL e remove', async () => {
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url }).expect(422); // sem token salvo
    await admin.put('/whatsapp/connection').send({ baseUrl: 'https://u:p@x.test', token: TOKEN }).expect(422);
    await admin.put('/whatsapp/connection').send({ baseUrl: 'https://x.test/?a=1', token: TOKEN }).expect(422);
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: 'curto' }).expect(422);

    const res = await admin.put('/whatsapp/connection').send({ baseUrl: `${fake.url}/`, token: TOKEN }).expect(200);
    expect(res.body).toMatchObject({ configured: true, source: 'database', baseUrl: fake.url, tokenHint: '9876', state: 'connected', connected: true });
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
    expect(fake.received.find((r) => r.path === '/instance/status')?.token).toBe(TOKEN);

    const row = await ctx.prisma.whatsappConnection.findUniqueOrThrow({ where: { id: 'default' } });
    expect(row.tokenCiphertext).not.toContain(TOKEN);
    expect(row.tokenCiphertext).not.toBe(TOKEN);

    // token vazio mantém o atual
    fake.received.length = 0;
    const again = await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: '' }).expect(200);
    expect(again.body.tokenHint).toBe('9876');
    expect(fake.received[0]?.token).toBe(TOKEN);

    fake.state.connected = false;
    expect((await admin.get('/whatsapp/connection').expect(200)).body).toMatchObject({ state: 'disconnected', connected: false });
    fake.state.connected = true;

    const audits = await ctx.prisma.auditLog.findMany({ where: { action: { startsWith: 'whatsapp.' } } });
    expect(audits.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain(TOKEN);
    expect(audits[0]?.metadata).toEqual({ host: new URL(fake.url).host });
  });

  it('envio individual: número e texto com /convite#, convite anterior revogado, SENT e auditoria limpa', async () => {
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: TOKEN }).expect(200);
    const p = await person();
    const old = await ctx.prisma.staffInvite.create({
      data: { userId: p.user.id, tokenHash: 'a'.repeat(64), expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const res = await admin.post(`/users/${p.user.id}/access-message`).expect(200);
    expect(res.body).toMatchObject({ userId: p.user.id, status: 'QUEUED' });
    await access.drain();

    expect(sends()).toHaveLength(1);
    expect(sends()[0]?.body.number).toBe(p.user.whatsapp);
    expect(sends()[0]?.body.text).toContain('/convite#');
    expect(sends()[0]?.body.text).toContain('com seu CPF, e-mail ou celular');
    expect((await ctx.prisma.staffInvite.findUniqueOrThrow({ where: { id: old.id } })).revokedAt).not.toBeNull();
    const msg = await ctx.prisma.staffAccessMessage.findFirstOrThrow({ where: { userId: p.user.id } });
    expect(msg.status).toBe('SENT');
    expect(msg.inviteId).not.toBeNull();
    expect(msg.finishedAt).not.toBeNull();

    const logs = JSON.stringify(
      await ctx.prisma.auditLog.findMany({ where: { action: { in: ['user.access_message.queued', 'user.access_message.sent', 'user.invited'] } } }),
    );
    expect(logs).toContain('"channel":"whatsapp"');
    expect(logs).not.toContain(TOKEN);
    expect(logs).not.toContain('/convite');
    expect(logs).not.toContain(p.user.whatsapp as string);

    const list = await admin.get('/users').query({ search: p.user.name }).expect(200);
    expect(list.body.items[0].lastAccessMessage).toMatchObject({ status: 'SENT', error: null });
  });

  it('409: bloqueada, sem WhatsApp, já na fila; 404 inexistente', async () => {
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: TOKEN }).expect(200);
    const blocked = await person({ status: 'BLOCKED' });
    const r1 = await admin.post(`/users/${blocked.user.id}/access-message`).expect(409);
    expect(r1.body.message).toBe('Libere o acesso da pessoa antes de enviar.');
    const none = await person({ whatsapp: null });
    await admin.post(`/users/${none.user.id}/access-message`).expect(409);
    const queued = await person();
    await ctx.prisma.staffAccessMessage.create({ data: { userId: queued.user.id, status: 'QUEUED' } });
    const r3 = await admin.post(`/users/${queued.user.id}/access-message`).expect(409);
    expect(r3.body.message).toContain('fila');
    await admin.post('/users/00000000-0000-7000-8000-000000000000/access-message').expect(404);
    await ctx.prisma.staffAccessMessage.deleteMany();
  });

  it('lote: seleciona só quem deve receber; rota estática não cai no :id; cancelamento', async () => {
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: TOKEN }).expect(200);
    await ctx.prisma.user.updateMany({ where: { roles: { has: 'SELLER' } }, data: { lastLoginAt: new Date() } });
    const ok1 = await person();
    const ok2 = await person({ status: 'ACTIVE' });
    await person({ status: 'BLOCKED' });
    await person({ status: 'DEACTIVATED' });
    await person({ whatsapp: null });
    await person({ lastLoginAt: new Date() });
    const openSent = await person();
    const invite = await ctx.prisma.staffInvite.create({
      data: { userId: openSent.user.id, tokenHash: 'b'.repeat(64), expiresAt: new Date(Date.now() + 3_600_000) },
    });
    await ctx.prisma.staffAccessMessage.create({ data: { userId: openSent.user.id, status: 'SENT', inviteId: invite.id } });
    const expired = await person();
    const oldInvite = await ctx.prisma.staffInvite.create({
      data: { userId: expired.user.id, tokenHash: 'c'.repeat(64), expiresAt: new Date(Date.now() + 1000), revokedAt: new Date() },
    });
    await ctx.prisma.staffAccessMessage.create({ data: { userId: expired.user.id, status: 'SENT', inviteId: oldInvite.id } });

    const overview = await admin.get('/users/access-messages').expect(200);
    expect(overview.body).toMatchObject({ configured: true, pendingTargets: 3, queue: { queued: 0, sending: 0 } });

    await admin.post('/users/access-messages/bulk').send({ confirm: 'sim' }).expect(422);
    const bulk = await admin.post('/users/access-messages/bulk').send({ confirm: 'ENVIAR' }).expect(200);
    expect(bulk.body.queued).toBe(3);
    // cancela os que ainda estiverem na fila (o worker pode já ter começado)
    const canceled = await admin.post('/users/access-messages/cancel').expect(200);
    await access.drain();
    const total = await ctx.prisma.staffAccessMessage.count({ where: { userId: { in: [ok1.user.id, ok2.user.id, expired.user.id] }, status: { in: ['SENT', 'CANCELED'] } } });
    expect(total).toBe(3 + 1 /* o SENT antigo de expired */);
    expect(canceled.body.canceled + sends().length).toBe(3);
    expect(sends().map((s) => s.body.number)).not.toContain(openSent.user.whatsapp);
    // segundo lote: quem acabou de receber (convite aberto) fica de fora
    const second = await admin.post('/users/access-messages/bulk').send({ confirm: 'ENVIAR' }).expect(200);
    expect(second.body.queued).toBe(canceled.body.canceled);
    await access.drain();
  });

  it('cancelamento tira os QUEUED da fila', async () => {
    const p = await person();
    await ctx.prisma.staffAccessMessage.create({ data: { userId: p.user.id, status: 'QUEUED' } });
    const res = await admin.post('/users/access-messages/cancel').expect(200);
    expect(res.body.canceled).toBe(1);
    expect((await ctx.prisma.staffAccessMessage.findFirstOrThrow({ where: { userId: p.user.id } })).status).toBe('CANCELED');
  });

  it('erro fatal 401 derruba os demais da fila e revoga o convite novo', async () => {
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: TOKEN }).expect(200);
    fake.state.mode = 'unauthorized';
    const a = await person();
    const b = await person();
    await ctx.prisma.staffAccessMessage.createMany({
      data: [
        { userId: a.user.id, createdAt: new Date(Date.now() - 2000) },
        { userId: b.user.id, createdAt: new Date(Date.now() - 1000) },
      ],
    });
    await access.drain();
    const first = await ctx.prisma.staffAccessMessage.findFirstOrThrow({ where: { userId: a.user.id } });
    const second = await ctx.prisma.staffAccessMessage.findFirstOrThrow({ where: { userId: b.user.id } });
    expect(first.status).toBe('FAILED');
    expect(second.status).toBe('FAILED');
    expect(second.error).toMatch(/^Não enviado:/);
    expect(sends()).toHaveLength(1);
    expect(await ctx.prisma.staffInvite.count({ where: { userId: a.user.id, usedAt: null, revokedAt: null } })).toBe(0);
  });

  it('falha só desta pessoa: erro sem telefone nem URL e o lote segue', async () => {
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: TOKEN }).expect(200);
    fake.state.mode = 'bad';
    const a = await person();
    await admin.post(`/users/${a.user.id}/access-message`).expect(200);
    await access.drain();
    const msg = await ctx.prisma.staffAccessMessage.findFirstOrThrow({ where: { userId: a.user.id } });
    expect(msg.status).toBe('FAILED');
    expect(msg.error).not.toMatch(/\d{8,}|https?:/);
    expect(msg.error).toContain('inválido');
  });

  it('timeout: FAILED com aviso e o convite continua válido', async () => {
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: TOKEN }).expect(200);
    fake.state.mode = 'slow';
    const a = await person();
    const realTimeout = AbortSignal.timeout;
    AbortSignal.timeout = (() => realTimeout.call(AbortSignal, 300)) as typeof AbortSignal.timeout;
    try {
      await admin.post(`/users/${a.user.id}/access-message`).expect(200);
      await access.drain();
    } finally {
      AbortSignal.timeout = realTimeout;
    }
    const msg = await ctx.prisma.staffAccessMessage.findFirstOrThrow({ where: { userId: a.user.id } });
    expect(msg.status).toBe('FAILED');
    expect(msg.error).toMatch(/^Tempo esgotado/);
    expect(await ctx.prisma.staffInvite.count({ where: { userId: a.user.id, usedAt: null, revokedAt: null } })).toBe(1);
  });

  it('remove a conexão salva', async () => {
    await admin.put('/whatsapp/connection').send({ baseUrl: fake.url, token: TOKEN }).expect(200);
    const res = await admin.delete('/whatsapp/connection').expect(200);
    expect(res.body).toMatchObject({ configured: false, state: 'unconfigured' });
    expect(await ctx.prisma.whatsappConnection.count()).toBe(0);
  });
});
