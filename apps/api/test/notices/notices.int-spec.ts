/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnnouncementsService } from '../../src/modules/notices/announcements.service.js';
import { NotificationService } from '../../src/core/notifications/notification.service.js';
import {
  anonymous,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

describe('avisos e comunicados (F14, F15)', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let seller: TestClient;
  let sellerId: string;
  let cashier: TestClient;
  let event: Awaited<ReturnType<typeof createEvent>>;

  const login = async (roles: Parameters<typeof createStaffUser>[1]) => {
    const person = await createStaffUser(ctx, roles);
    return { person, client: await loginAs(ctx, { identifier: person.user.email, password: person.password }) };
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    event = await createEvent(ctx);
    admin = (await login('ADMIN')).client;
    const s = await login('SELLER');
    seller = s.client;
    sellerId = s.person.user.id;
    cashier = (await login('CASHIER')).client;
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('exige sessão e perfil: anônimo 401; comunicado só ADMIN', async () => {
    await anonymous(ctx).get('/notices').expect(401);
    await anonymous(ctx).get('/notices/unread-count').expect(401);
    expect((await seller.post('/announcements').send({ body: 'Olá time' })).status).toBe(403);
    expect((await seller.get('/announcements')).status).toBe(403);
    expect((await seller.get('/announcements/audience-count')).status).toBe(403);
    expect((await seller.post('/announcements/00000000-0000-7000-8000-000000000000/cancel')).status).toBe(403);
  });

  it('comunicado para um perfil chega só a quem tem o perfil, com contagem e leitura', async () => {
    const created = await admin.post('/announcements').send({ body: 'Reunião no palco às 14h', audienceRoles: ['SELLER'] });
    expect(created.status).toBe(201);
    expect(created.body.sentAt).not.toBeNull();
    expect(created.body.recipientCount).toBe(1);
    expect(created.body.readCount).toBe(0);

    const mine = await seller.get('/notices');
    expect(mine.status).toBe(200);
    expect(mine.body.items[0]).toMatchObject({ kind: 'ANNOUNCEMENT', body: 'Reunião no palco às 14h', read: false });
    expect(mine.body.unreadCount).toBe(1);
    expect((await cashier.get('/notices')).body.items).toHaveLength(0);
    expect((await cashier.get('/notices/unread-count')).body).toEqual({ unreadCount: 0 });

    // IDOR: quem não é do público não marca (nem cria leitura) como lido.
    await cashier.post('/notices/read').send({ ids: [created.body.id] }).expect(200);
    expect(await ctx.prisma.noticeRead.count({ where: { noticeId: created.body.id } })).toBe(0);

    const read = await seller.post('/notices/read').send({ ids: [created.body.id] });
    expect(read.body).toEqual({ unreadCount: 0 });
    // Idempotente.
    await seller.post('/notices/read').send({ ids: [created.body.id] }).expect(200);
    const list = await admin.get('/announcements');
    expect(list.body.items.find((item: { id: string }) => item.id === created.body.id).readCount).toBe(1);
    expect((await seller.post('/notices/read').send({})).status).toBe(422);
  });

  it('aviso pessoal só aparece para o alvo; "ler tudo" zera o contador', async () => {
    await ctx.app.get(NotificationService).notify({
      eventId: event.id,
      kind: 'FORM_FILLED',
      body: 'Formulário preenchido',
      targetUserIds: [sellerId],
      metadata: { orderId: 'abc' },
    });
    const mine = await seller.get('/notices?kind=FORM_FILLED');
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0].metadata).toEqual({ orderId: 'abc' });
    expect((await cashier.get('/notices?kind=FORM_FILLED')).body.items).toHaveLength(0);
    expect((await admin.get('/notices?kind=FORM_FILLED')).body.items).toHaveLength(0);
    await seller.post('/notices/read').send({ all: true }).expect(200);
    expect((await seller.get('/notices/unread-count')).body.unreadCount).toBe(0);
  });

  it('aviso com alvo pessoal e perfil juntos chega ao alvo e a quem tem o perfil', async () => {
    await ctx.app.get(NotificationService).notify({
      eventId: event.id,
      kind: 'APPROVAL_REQUESTED',
      body: 'Aprovação pedida',
      audienceRoles: ['ADMIN'],
      targetUserIds: [sellerId],
    });
    expect((await seller.get('/notices?kind=APPROVAL_REQUESTED')).body.items).toHaveLength(1);
    const adminList = await admin.get('/notices?kind=APPROVAL_REQUESTED');
    expect(adminList.body.items).toHaveLength(1);
    expect((await admin.get('/notices/unread-count')).body.unreadCount).toBeGreaterThan(0);
    expect((await cashier.get('/notices?kind=APPROVAL_REQUESTED')).body.items).toHaveLength(0);
  });

  it('contagem do público, validação do agendamento e cancelamento', async () => {
    expect((await admin.get('/announcements/audience-count?roles=SELLER,CASHIER')).body.count).toBe(2);
    expect((await admin.get('/announcements/audience-count')).body.count).toBe(3);

    expect((await admin.post('/announcements').send({ body: 'passado', scheduledFor: new Date(Date.now() - 60_000).toISOString() })).status).toBe(422);
    expect(
      (await admin.post('/announcements').send({ body: 'longe', scheduledFor: new Date(Date.now() + 40 * 86_400_000).toISOString() })).status,
    ).toBe(422);

    const scheduled = await admin
      .post('/announcements')
      .send({ body: 'Vai ser cancelado', scheduledFor: new Date(Date.now() + 3_600_000).toISOString() });
    expect(scheduled.status).toBe(201);
    expect(scheduled.body.sentAt).toBeNull();
    expect((await seller.get('/notices')).body.items.some((i: { body: string }) => i.body === 'Vai ser cancelado')).toBe(false);

    const canceled = await admin.post(`/announcements/${scheduled.body.id}/cancel`);
    expect(canceled.status).toBe(200);
    expect(canceled.body.canceledAt).not.toBeNull();
    expect((await admin.post(`/announcements/${scheduled.body.id}/cancel`)).status).toBe(409);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'announcement.canceled' } })).toBe(1);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'announcement.created' } })).toBe(2);
  });

  it('o agendador envia os vencidos uma única vez e não envia os cancelados', async () => {
    const due = await ctx.prisma.notice.create({
      data: {
        eventId: event.id,
        kind: 'ANNOUNCEMENT',
        body: 'Agendado vencido',
        audienceRoles: ['CASHIER'],
        scheduledFor: new Date(Date.now() - 1000),
      },
    });
    const canceled = await ctx.prisma.notice.create({
      data: {
        eventId: event.id,
        kind: 'ANNOUNCEMENT',
        body: 'Agendado cancelado',
        audienceRoles: ['CASHIER'],
        scheduledFor: new Date(Date.now() - 1000),
        canceledAt: new Date(),
      },
    });
    const service = ctx.app.get(AnnouncementsService);
    expect(await service.sweep()).toBe(1);
    expect(await service.sweep()).toBe(0);
    const row = await ctx.prisma.notice.findUniqueOrThrow({ where: { id: due.id } });
    expect(row.sentAt).not.toBeNull();
    expect((await ctx.prisma.notice.findUniqueOrThrow({ where: { id: canceled.id } })).sentAt).toBeNull();
    expect((await cashier.get('/notices')).body.items[0].body).toBe('Agendado vencido');
  });
});
