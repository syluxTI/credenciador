/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { markNow } from '../../src/modules/schedule/schedule.service.js';
import {
  anonymous,
  createCategory,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

describe('cronograma (F16)', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let seller: TestClient;
  const day1 = '2026-11-20';
  const day2 = '2026-11-21';

  beforeAll(async () => {
    ctx = await createTestApp();
    const event = await createEvent(ctx, {
      name: 'Evento X',
      venue: 'Local Fictício',
      capacity: 500,
      cashierLocation: 'Balcão A',
      days: [new Date(`${day1}T00:00:00Z`), new Date(`${day2}T00:00:00Z`)],
    });
    await createCategory(ctx, event, 'VIP');
    await createCategory(ctx, event, 'Gold');
    const a = await createStaffUser(ctx, 'ADMIN');
    const s = await createStaffUser(ctx, 'SELLER');
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    seller = await loginAs(ctx, { identifier: s.user.email, password: s.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('só ADMIN edita; qualquer perfil lê; anônimo 401', async () => {
    await anonymous(ctx).get('/schedule').expect(401);
    expect((await seller.post('/schedule').send({ day: day1, startTime: '09:00', title: 'Abertura' })).status).toBe(403);
    expect((await seller.patch('/schedule/00000000-0000-7000-8000-000000000000').send({ title: 'x1' })).status).toBe(403);
    expect((await seller.delete('/schedule/00000000-0000-7000-8000-000000000000')).status).toBe(403);
    expect((await seller.get('/schedule')).status).toBe(200);
  });

  it('CRUD com auditoria, validações e quadro de informações', async () => {
    const created = await admin
      .post('/schedule')
      .send({ day: day1, startTime: '10:00', endTime: '11:00', title: 'Abertura', location: 'Palco', isHighlight: true });
    expect(created.status).toBe(201);
    await admin.post('/schedule').send({ day: day2, startTime: '09:00', title: 'Painel final', speaker: 'Fulano' }).expect(201);

    expect((await admin.post('/schedule').send({ day: day1, startTime: '10:00', endTime: '09:00', title: 'Invertido' })).status).toBe(422);
    expect((await admin.post('/schedule').send({ day: '2026-12-01', startTime: '10:00', title: 'Fora' })).status).toBe(422);
    expect((await admin.patch(`/schedule/${created.body.id}`).send({ endTime: '09:00' })).status).toBe(422);

    const patched = await admin.patch(`/schedule/${created.body.id}`).send({ title: 'Abertura oficial' });
    expect(patched.body.title).toBe('Abertura oficial');

    const view = await seller.get('/schedule');
    expect(view.body.eventName).toBe('Evento X');
    expect(view.body.info).toEqual({ venue: 'Local Fictício', capacity: 500, cashierLocation: 'Balcão A', ticketTypes: ['Gold', 'VIP'] });
    expect(view.body.days.map((d: { label: string }) => d.label)).toEqual(['Dia 1', 'Dia 2']);
    expect(view.body.days[0].items[0]).toMatchObject({ title: 'Abertura oficial', isHighlight: true });

    await admin.delete(`/schedule/${created.body.id}`).expect(204);
    expect((await admin.delete(`/schedule/${created.body.id}`)).status).toBe(404);
    for (const action of ['schedule.created', 'schedule.updated', 'schedule.deleted']) {
      expect(await ctx.prisma.auditLog.count({ where: { action: action as 'schedule.created' } }), action).toBeGreaterThan(0);
    }
  });

  it('item "Agora": entre início e fim, ou até o início do próximo', () => {
    const row = (id: string, startTime: string, endTime: string | null) =>
      ({ id, day: new Date(`${day1}T00:00:00Z`), startTime, endTime }) as never;
    const rows = [row('a', '09:00', '10:00'), row('b', '10:00', null), row('c', '11:30', '12:00')];
    expect([...markNow(rows, day1, '09:30')]).toEqual(['a']);
    expect([...markNow(rows, day1, '10:45')]).toEqual(['b']);
    expect([...markNow(rows, day1, '11:45')]).toEqual(['c']);
    expect([...markNow(rows, day1, '12:00')]).toEqual([]);
    expect([...markNow(rows, day2, '09:30')]).toEqual([]);
  });
});
