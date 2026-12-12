/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- o corpo das respostas do supertest é `any` */
import { createHash } from 'node:crypto';
import { INVITE_INVALID_MESSAGE } from '@credenciador/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  anonymous,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
} from '../helpers/index.js';

const STRONG = 'Girassol-Veloz-Montanha-77!';
const sha = (value: string): string => createHash('sha256').update(value).digest('hex');

describe('convite de primeiro acesso da equipe', () => {
  let ctx: TestApp;
  // Cada teste chega de um IP próprio (X-Forwarded-For): o balde por IP não vaza de um teste para o outro.
  let clientIp = '10.9.0.1';
  let counter = 0;
  const anon = () => ({ post: (path: string) => anonymous(ctx).post(path).set('X-Forwarded-For', clientIp) });
  beforeEach(() => {
    counter += 1;
    clientIp = `10.9.0.${counter}`;
  });
  let admin: Awaited<ReturnType<typeof loginAs>>;
  beforeAll(async () => {
    ctx = await createTestApp({ INVITE_TOKEN_MAX_PER_HOUR: '6', INVITE_IP_MAX_PER_HOUR: '8' });
    await createEvent(ctx, { name: 'Evento do Convite' });
    const staff = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: staff.user.email, password: staff.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  /** Cadastra pelo admin e devolve o token do link (`/convite#<token>`). */
  async function invitePerson(roles: string[] = ['SELLER']) {
    const n = Math.floor(Math.random() * 1e9);
    const res = await admin
      .post('/users')
      .send({
        name: `Mariana Costa ${n}`,
        cpf: (await import('../../src/cli/document-generator.js')).generateCpf(),
        whatsapp: `5511${(900_000_000 + (n % 99_999_999)).toString()}`,
        roles,
        teamName: 'Time Convite',
      })
      .expect(201);
    const token = (res.body.invite.url as string).split('#')[1] as string;
    return { userId: res.body.user.id as string, token, body: res.body };
  }

  it('o link leva o token no FRAGMENTO, o banco guarda só o hash e há link wa.me', async () => {
    const { userId, token, body } = await invitePerson();
    expect(body.invite.url).toMatch(/^http:\/\/app\.test\/convite#[\w-]{20,}$/);
    expect(body.invite.whatsappUrl).toMatch(/^https:\/\/wa\.me\/55\d{10,11}\?text=/);
    expect(decodeURIComponent(body.invite.whatsappUrl)).toContain(body.invite.url);
    const rows = await ctx.prisma.staffInvite.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toBe(sha(token));
    expect(JSON.stringify(rows)).not.toContain(token);
    const hours = ((rows[0]?.expiresAt.getTime() ?? 0) - (rows[0]?.createdAt.getTime() ?? 0)) / 3_600_000;
    expect(Math.round(hours)).toBe(48);
    expect(body.user.status).toBe('INVITED');
  });

  it('inspect: mostra nome, perfis e evento; token inexistente = 410 com mensagem uniforme', async () => {
    const { token } = await invitePerson(['SELLER', 'CREDENTIALER']);
    const ok = await anon().post('/auth/invite/inspect').send({ token }).expect(200);
    expect(ok.body).toMatchObject({
      firstName: 'Mariana',
      roles: ['SELLER', 'CREDENTIALER'],
      teamName: 'Time Convite',
      eventName: 'Evento do Convite',
      replacesPassword: false,
    });
    const bad = await anon().post('/auth/invite/inspect').send({ token: 'x'.repeat(43) }).expect(410);
    expect(bad.body).toMatchObject({ code: 'INVITE_INVALID', message: INVITE_INVALID_MESSAGE });
  });

  it('accept: cria a senha, ativa a pessoa, abre a sessão e o token vale UMA vez só', async () => {
    const { userId, token } = await invitePerson();
    const res = await anon()
      .post('/auth/invite/accept')
      .send({ token, password: STRONG, passwordConfirmation: STRONG })
      .expect(201);
    expect(res.body.user.id).toBe(userId);
    expect(res.headers['set-cookie']).toBeTruthy();
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ status: 'ACTIVE', mustChangePassword: false });
    expect(user.passwordHash).toBeTruthy();
    expect(await ctx.prisma.auditLog.count({ where: { action: 'auth.invite.accepted', actorUserId: userId } })).toBe(1);
    // segundo uso: mesmo erro uniforme
    const again = await anon()
      .post('/auth/invite/accept')
      .send({ token, password: STRONG, passwordConfirmation: STRONG })
      .expect(410);
    expect(again.body.code).toBe('INVITE_INVALID');
    // e a pessoa já entra pelo CPF
    await anon().post('/auth/login').send({ identifier: user.cpf, password: STRONG }).expect(200);
  });

  it('aceites simultâneos do mesmo convite: só um vence', async () => {
    const { userId, token } = await invitePerson();
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        anon().post('/auth/invite/accept').send({ token, password: STRONG, passwordConfirmation: STRONG }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 410).length).toBeGreaterThanOrEqual(3);
    expect(await ctx.prisma.session.count({ where: { userId } })).toBe(1);
  });

  it('senha fraca ou confirmação diferente é recusada e o convite continua valendo', async () => {
    const { token } = await invitePerson();
    const weak = await anon()
      .post('/auth/invite/accept')
      .send({ token, password: 'senha12345', passwordConfirmation: 'senha12345' });
    expect([422, 400]).toContain(weak.status);
    await anon()
      .post('/auth/invite/accept')
      .send({ token, password: STRONG, passwordConfirmation: `${STRONG}x` })
      .expect(422);
    await anon()
      .post('/auth/invite/accept')
      .send({ token, password: STRONG, passwordConfirmation: STRONG })
      .expect(201);
  });

  it('convite expirado (48 h) é recusado', async () => {
    const { userId, token } = await invitePerson();
    await ctx.prisma.$executeRaw`UPDATE staff_invites SET created_at = now() - interval '50 hours', expires_at = now() - interval '2 hours' WHERE user_id = ${userId}::uuid`;
    await anon().post('/auth/invite/inspect').send({ token }).expect(410);
    await anon().post('/auth/invite/accept').send({ token, password: STRONG, passwordConfirmation: STRONG }).expect(410);
  });

  it('reenviar revoga o convite anterior (o antigo morre, o novo vale)', async () => {
    const { userId, token } = await invitePerson();
    const resent = await admin.post(`/users/${userId}/invite`).expect(200);
    const fresh = (resent.body.url as string).split('#')[1] as string;
    expect(fresh).not.toBe(token);
    await anon().post('/auth/invite/inspect').send({ token }).expect(410);
    await anon().post('/auth/invite/inspect').send({ token: fresh }).expect(200);
    const rows = await ctx.prisma.staffInvite.findMany({ where: { userId } });
    expect(rows.filter((r) => r.revokedAt === null && r.usedAt === null)).toHaveLength(1);
  });

  it('bloquear a pessoa revoga o convite aberto', async () => {
    const { userId, token } = await invitePerson();
    await admin.post(`/users/${userId}/block`).expect(200);
    await anon().post('/auth/invite/inspect').send({ token }).expect(410);
  });

  it('limite por IP conta só convite inválido: convites válidos não bloqueiam a rede', async () => {
    const tokens = [(await invitePerson()).token, (await invitePerson()).token, (await invitePerson()).token];
    // 12 chamadas válidas do mesmo IP, acima do limite de 8 por IP.
    for (const token of tokens) {
      for (let i = 0; i < 4; i += 1) expect((await anon().post('/auth/invite/inspect').send({ token })).status).toBe(200);
    }
  });

  it('limite por IP: token inválido consome o balde e, esgotado, bloqueia o IP (até com token certo)', async () => {
    const { token } = await invitePerson();
    const codes: number[] = [];
    for (let i = 0; i < 10; i += 1) codes.push((await anon().post('/auth/invite/inspect').send({ token: `${i}`.repeat(43) })).status);
    expect(codes[0]).toBe(410);
    expect(codes.at(-1)).toBe(429);
    expect((await anon().post('/auth/invite/inspect').send({ token })).status).toBe(429);
  });

  it('limite por token: passou de 6 tentativas na hora, 429 (mesmo com o token certo)', async () => {
    const { token } = await invitePerson();
    const codes: number[] = [];
    for (let i = 0; i < 8; i += 1) codes.push((await anon().post('/auth/invite/inspect').send({ token })).status);
    expect(codes.slice(0, 6).every((code) => code === 200)).toBe(true);
    expect(codes.slice(6).every((code) => code === 429)).toBe(true);
  });

  it('foto logo depois do aceite: PUT /profile/photo guarda no banco e o perfil aponta para /files/:id', async () => {
    const { token } = await invitePerson();
    const accepted = await anon().post('/auth/invite/accept').send({ token, password: STRONG, passwordConfirmation: STRONG }).expect(201);
    const client = await loginAs(ctx, { identifier: (await ctx.prisma.user.findUniqueOrThrow({ where: { id: accepted.body.user.id as string } })).cpf as string, password: STRONG });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const res = await client.put('/profile/photo').attach('file', png, { filename: 'foto.png', contentType: 'image/png' }).expect(200);
    expect(res.body.photoUrl).toMatch(/^\/api\/v1\/files\/[0-9a-f-]{36}$/);
    const served = await client.get(res.body.photoUrl as string).expect(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cache-control']).toBe('private, max-age=86400');
  });
});
