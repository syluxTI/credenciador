/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any` */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  API,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
} from '../helpers/index.js';

const NEW_PASSWORD = 'Girassol-Veloz-Montanha-77!';

describe('perfil e troca de senha', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('GET /profile: CPF sempre mascarado; perfis, time, líder e preferências; sem hash de senha', async () => {
    const leader = await createStaffUser(ctx, 'LEADER', { displayName: 'Líder T.' });
    const staff = await createStaffUser(ctx, ['SELLER', 'CREDENTIALER'], { leaderId: leader.user.id, teamName: 'Time Teste' });
    const client = await loginAs(ctx, { identifier: staff.user.email, password: staff.password });
    const res = await client.get('/profile').expect(200);
    expect(res.body).toMatchObject({
      id: staff.user.id,
      roles: ['SELLER', 'CREDENTIALER'],
      status: 'ACTIVE',
      teamName: 'Time Teste',
      leader: { id: leader.user.id, displayName: 'Líder T.' },
      preferences: { notifyEachSale: true, notifyMilestone: true },
      photoUrl: null,
    });
    expect(res.body.cpfMasked).toMatch(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/);
    expect(JSON.stringify(res.body)).not.toContain(staff.user.cpf as string);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/i);
    // PATCH /profile (nome, telefone) não existe mais: só preferências e foto.
    expect((await client.patch('/profile').send({ name: 'Outro' })).status).toBe(404);
  });

  it('PATCH /profile/preferences: grava, audita e recusa corpo vazio', async () => {
    const staff = await createStaffUser(ctx, 'SELLER');
    const client = await loginAs(ctx, { identifier: staff.user.email, password: staff.password });
    const res = await client.patch('/profile/preferences').send({ notifyEachSale: false }).expect(200);
    expect(res.body.preferences).toEqual({ notifyEachSale: false, notifyMilestone: true });
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: staff.user.id } });
    expect(row.notifyEachSale).toBe(false);
    expect((await client.patch('/profile/preferences').send({})).status).toBe(422);
    expect(await ctx.prisma.auditLog.count({ where: { action: 'profile.updated', actorUserId: staff.user.id } })).toBe(1);
  });

  it('troca de senha: rotaciona a sessão, encerra as outras e libera a troca obrigatória', async () => {
    const staff = await createStaffUser(ctx, 'CREDENTIALER', { mustChangePassword: true });
    const a = await loginAs(ctx, { identifier: staff.user.email, password: staff.password });
    const b = await loginAs(ctx, { identifier: staff.user.email, password: staff.password });
    expect((await a.get('/events/current')).status).toBe(403); // bloqueado até trocar

    const wrong = await a.post('/profile/change-password').send({ currentPassword: 'errada', newPassword: NEW_PASSWORD, newPasswordConfirmation: NEW_PASSWORD });
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe('CURRENT_PASSWORD_INVALID');

    const res = await a.post('/profile/change-password').send({ currentPassword: staff.password, newPassword: NEW_PASSWORD, newPasswordConfirmation: NEW_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.mustChangePassword).toBe(false);
    const newCookie = (res.headers['set-cookie'] as unknown as string[]).join();
    expect(newCookie).toContain('HttpOnly');
    // O agente guardou o cookie NOVO: segue autenticado, com uma única sessão ativa (a rotacionada).
    expect((await a.get('/auth/session')).status).toBe(200);
    const sessions = await a.get('/profile/sessions');
    expect(sessions.body.items).toHaveLength(1);
    expect((await b.get('/auth/session')).status).toBe(401);
    const fresh = request.agent(ctx.server);
    expect((await fresh.post(`${API}/auth/login`).send({ identifier: staff.user.email, password: NEW_PASSWORD })).status).toBe(200);
  });

  it('sessões: lista com descrição, encerra só as próprias, revoga as outras; isolamento entre usuários (cenário 8)', async () => {
    const one = await createStaffUser(ctx, 'SELLER');
    const two = await createStaffUser(ctx, 'SELLER');
    const a1 = await loginAs(ctx, { identifier: one.user.email, password: one.password });
    const a2 = await loginAs(ctx, { identifier: one.user.email, password: one.password });
    const other = await loginAs(ctx, { identifier: two.user.email, password: two.password });

    const list = await a1.get('/profile/sessions');
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(list.body.items[0].device).toBeTruthy();

    const foreign = (await other.get('/profile/sessions')).body.items[0].id as string;
    expect((await a1.delete(`/profile/sessions/${foreign}`)).status).toBe(404);
    expect((await other.get('/auth/session')).status).toBe(200);

    const revoked = await a1.post('/profile/sessions/revoke-others');
    expect(revoked.body.revoked).toBe(1);
    expect((await a2.get('/auth/session')).status).toBe(401);
    expect((await a1.get('/auth/session')).status).toBe(200);
    expect((await other.get('/auth/session')).status).toBe(200);
  });
});
