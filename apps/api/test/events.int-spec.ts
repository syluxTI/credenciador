/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  anonymous,
  createCategory,
  createEvent,
  createStaffUser,
  createTestApp,
  createTicket,
  loginAs,
  type TestApp,
  type TestClient,
} from './helpers/index.js';
import { EventsService } from '../src/modules/events/events.service.js';

describe('eventos', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let credentialer: TestClient;
  beforeAll(async () => {
    ctx = await createTestApp({ SUPPORT_CONTACT: 'ajuda@exemplo.test', APP_NAME: 'Mirante Teste' });
    const a = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    credentialer = await loginAs(ctx, { identifier: c.user.email, password: c.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('EventsService.resolve: EVENT_NOT_CONFIGURED sem evento padrão; 404 para id inexistente', async () => {
    const events = ctx.app.get(EventsService);
    await expect(events.resolve()).rejects.toMatchObject({ code: 'EVENT_NOT_CONFIGURED', status: 409 });
    await expect(events.resolve('00000000-0000-7000-8000-000000000000')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const res = await admin.get('/events/current').expect(409);
    expect(res.body.code).toBe('EVENT_NOT_CONFIGURED');
    const pub = await anonymous(ctx).get('/public/config').expect(200);
    expect(pub.body.event).toBeNull(); // sem evento padrão a config pública ainda responde
  });

  describe('com evento padrão', () => {
    let eventId: string;
    beforeAll(async () => {
      const event = await createEvent(ctx, {
        name: 'Festival Teste',
        venue: 'Arena',
        timezone: 'America/Sao_Paulo',
      });
      eventId = event.id;
    });

    it('GET /public/config é pública e só traz o que é seguro', async () => {
      const res = await anonymous(ctx).get('/public/config').expect(200);
      expect(res.body).toMatchObject({
        appName: 'Mirante Teste',
        supportContact: 'ajuda@exemplo.test',
        apiVersion: expect.any(String),
        event: { id: eventId, name: 'Festival Teste', venue: 'Arena', timezone: 'America/Sao_Paulo', days: [] },
      });
      expect(Object.keys(res.body.event).sort()).toEqual([
        'days',
        'endsAt',
        'id',
        'name',
        'startsAt',
        'timezone',
        'venue',
      ]);
    });

    it('GET /events/current: qualquer perfil autenticado; GET /events só ADMIN', async () => {
      const current = await credentialer.get('/events/current').expect(200);
      expect(current.body).toMatchObject({
        id: eventId,
        isDefault: true,
        externalQrRequiresConfirmation: true,
      });
      await credentialer.get('/events').expect(403);
      const list = await admin.get('/events').expect(200);
      expect(list.body.items).toHaveLength(1);
    });

    it('PATCH /events/:id (ADMIN): atualiza, valida período e audita', async () => {
      const res = await admin
        .patch(`/events/${eventId}`)
        .send({
          name: 'Festival Renomeado',
          startsAt: '2026-12-01T20:00:00.000Z',
          endsAt: '2026-12-02T04:00:00.000Z',
          description: '',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        name: 'Festival Renomeado',
        startsAt: '2026-12-01T20:00:00.000Z',
        description: null,
      });
      const audit = await ctx.prisma.auditLog.findFirst({
        where: { action: 'event.updated', entityId: eventId },
      });
      expect(audit?.metadata).toMatchObject({ fields: expect.arrayContaining(['name', 'startsAt']) });

      const bad = await admin
        .patch(`/events/${eventId}`)
        .send({ endsAt: '2026-11-30T00:00:00.000Z' })
        .expect(422);
      expect(bad.body.details[0].path).toBe('endsAt');
      const tz = await admin.patch(`/events/${eventId}`).send({ timezone: 'Marte/Olimpo' }).expect(422);
      expect(tz.body.details[0].path).toBe('timezone');
      await credentialer.patch(`/events/${eventId}`).send({ name: 'Hack' }).expect(403);
      await admin.patch('/events/00000000-0000-7000-8000-000000000000').send({ name: 'Nada' }).expect(404);
    });

    it('PATCH /events/:id: dias, janela da meta, lugares, público esperado e local do caixa; today() no fuso', async () => {
      const res = await admin
        .patch(`/events/${eventId}`)
        .send({
          days: ['2026-11-20', '2026-11-21'],
          goalWindowStart: '2026-11-20',
          goalWindowEnd: '2026-11-30',
          capacity: 2000,
          expectedAttendance: 1500,
          cashierLocation: 'Balcão 1',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        days: ['2026-11-20', '2026-11-21'],
        goalWindowStart: '2026-11-20',
        goalWindowEnd: '2026-11-30',
        capacity: 2000,
        expectedAttendance: 1500,
        cashierLocation: 'Balcão 1',
      });
      expect((await admin.patch(`/events/${eventId}`).send({ days: ['2026-11-21', '2026-11-20'] })).status).toBe(422);
      expect((await admin.patch(`/events/${eventId}`).send({ goalWindowStart: '2026-12-01', goalWindowEnd: '2026-11-30' })).status).toBe(422);

      const events = ctx.app.get(EventsService);
      const event = await events.resolve(eventId);
      // 23h30 de 20/11 em Brasília ainda é dia 20 (UTC já seria dia 21)
      expect(events.today(event, new Date('2026-11-21T02:30:00Z'))).toEqual({ date: '2026-11-20', dayIndex: 0, isLive: true });
      expect(events.today(event, new Date('2026-11-21T15:00:00Z'))).toEqual({ date: '2026-11-21', dayIndex: 1, isLive: true });
      expect(events.today(event, new Date('2026-11-25T15:00:00Z'))).toEqual({ date: '2026-11-25', dayIndex: null, isLive: false });
      expect(events.today({ ...event, status: 'DRAFT' }, new Date('2026-11-20T15:00:00Z')).isLive).toBe(false);
      const current = await credentialer.get('/events/current').expect(200);
      expect(current.body.today).toMatchObject({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    });

    it('GET /events/:id/categories: todo o time; selo (tier), contagem e ativos de hoje', async () => {
      const vip = await createCategory(ctx, { id: eventId }, 'VIP');
      await createCategory(ctx, { id: eventId }, 'Pista');
      const checked = await createTicket(ctx, { category: vip });
      await createTicket(ctx, { category: vip });
      const events = ctx.app.get(EventsService);
      const today = events.today(await events.resolve(eventId)).date;
      await ctx.prisma.ticketValidation.create({
        data: {
          ticketId: checked.ticket.id,
          eventId,
          eventDay: new Date(`${today}T00:00:00Z`),
          validatedById: (await createStaffUser(ctx, 'CREDENTIALER')).user.id,
          outcome: 'APPROVED',
          method: 'MANUAL_SEARCH',
        },
      });
      for (const client of [admin, credentialer]) {
        const res = await client.get(`/events/${eventId}/categories`).expect(200);
        expect(res.body.items).toEqual([
          { id: expect.any(String), name: 'Pista', tier: null, ticketCount: 0, activeTodayCount: 0 },
          { id: vip.id, name: 'VIP', tier: 'VIP', ticketCount: 2, activeTodayCount: 1 },
        ]);
      }
      const seller = await createStaffUser(ctx, 'SELLER');
      const sellerClient = await loginAs(ctx, { identifier: seller.user.email, password: seller.password });
      await sellerClient.get(`/events/${eventId}/categories`).expect(200);
    });
  });
});
