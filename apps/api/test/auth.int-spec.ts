/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { createHash } from 'node:crypto';
import { hash as argonHash } from '@node-rs/argon2';
import { formatDocument, formatWhatsapp } from '@credenciador/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  anonymous,
  API,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  TEST_APP_URL,
  type TestApp,
} from './helpers/index.js';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

describe('autenticação: login, sessão e logout', () => {
  let ctx: TestApp;

  beforeAll(async () => {
    ctx = await createTestApp({ LOGIN_MAX_FAILURES: '5' });
    await createEvent(ctx);
  });
  afterAll(async () => {
    await ctx.close();
  });

  const cookieOf = (res: request.Response): string => {
    const header = (res.headers['set-cookie'] as unknown as string[] | undefined)?.[0];
    if (!header) throw new Error('sem Set-Cookie');
    return header;
  };

  describe('login da equipe', () => {
    it('cria sessão NOVA: cookie HttpOnly/SameSite=Strict, só o hash do token no banco, auditoria e last_login_at', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const res = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: user.email, password })
        .expect(200);

      const setCookie = cookieOf(res);
      expect(setCookie).toMatch(/^crd_session=/); // local: sem o prefixo __Host-
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Strict/i);
      expect(setCookie).toMatch(/Path=\//);
      expect(setCookie).not.toMatch(/Secure/i);

      expect(res.body).toMatchObject({
        user: {
          id: user.id,
          roles: ['ADMIN'],
          name: user.name,
          displayName: user.displayName,
          firstName: user.displayName.split(' ')[0],
          photoUrl: null,
          mustChangePassword: false,
        },
        csrfToken: expect.any(String),
        expiresAt: expect.any(String),
      });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|argon2/i);

      const token = /^crd_session=([^;]+)/.exec(setCookie)?.[1] as string;
      const sessions = await ctx.prisma.session.findMany({ where: { userId: user.id } });
      expect(sessions).toHaveLength(1);
      expect(sessions[0]?.tokenHash).toBe(sha256(token));
      expect(JSON.stringify(sessions)).not.toContain(token);
      expect(Buffer.from(token, 'base64url')).toHaveLength(32); // 256 bits

      expect(
        (await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).lastLoginAt,
      ).toBeInstanceOf(Date);
      const audit = await ctx.prisma.auditLog.findFirst({
        where: { action: 'auth.login.success', actorUserId: user.id },
      });
      expect(audit).toMatchObject({ outcome: 'SUCCESS', actorRoles: ['ADMIN'] });
      expect(audit?.requestId).toBeTruthy();
      expect(JSON.stringify(audit)).not.toContain(password);
    });

    it('e-mail é case-insensitive e cada login abre uma sessão nova', async () => {
      const { user, password } = await createStaffUser(ctx, 'CREDENTIALER', {
        email: 'Fulano.Credenciador@Exemplo.test',
      });
      const a = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: 'fulano.credenciador@exemplo.TEST', password })
        .expect(200);
      const b = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: user.email, password })
        .expect(200);
      expect(cookieOf(a)).not.toBe(cookieOf(b));
      expect(await ctx.prisma.session.count({ where: { userId: user.id } })).toBe(2);
    });

    it('rehash transparente quando o hash tem parâmetros mais fracos', async () => {
      const weak = await argonHash('Senha-Fraca-Antiga-1', {
        algorithm: 2,
        memoryCost: 8_192,
        timeCost: 1,
        parallelism: 1,
      });
      const { user } = await createStaffUser(ctx, 'CREDENTIALER', { passwordHash: weak });
      await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: user.email, password: 'Senha-Fraca-Antiga-1' })
        .expect(200);
      const updated = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(updated.passwordHash).not.toBe(weak);
      expect(ctx.passwords.needsRehash(updated.passwordHash as string)).toBe(false);
      expect(await ctx.passwords.verify(updated.passwordHash as string, 'Senha-Fraca-Antiga-1')).toBe(true);
    });
  });

  describe('login por CPF, WhatsApp ou e-mail', () => {
    it('aceita CPF com ou sem máscara e WhatsApp com ou sem DDI/máscara (mesma pessoa, mesma senha)', async () => {
      const { user, password } = await createStaffUser(ctx, 'SELLER');
      const cpf = user.cpf as string;
      const whatsapp = user.whatsapp as string;
      for (const identifier of [
        cpf,
        formatDocument(cpf),
        whatsapp,
        whatsapp.slice(2),
        formatWhatsapp(whatsapp),
        user.email,
      ]) {
        const res = await anonymous(ctx).post('/auth/login').send({ identifier, password }).expect(200);
        expect(res.body.user.id).toBe(user.id);
        expect(res.body.user.roles).toEqual(['SELLER']);
      }
    });

    it('11 dígitos que são CPF de uma pessoa e celular de outra: vale a senha de cada uma', async () => {
      const a = await createStaffUser(ctx, 'SELLER');
      // Celular da pessoa B = os 11 dígitos do CPF da pessoa A.
      const b = await createStaffUser(ctx, 'CASHIER', { whatsapp: `55${a.user.cpf}` });
      const asA = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: a.user.cpf, password: a.password })
        .expect(200);
      expect(asA.body.user.id).toBe(a.user.id);
      const otherPassword = 'Outra-Senha-Forte-2026!';
      await ctx.prisma.user.update({
        where: { id: b.user.id },
        data: { passwordHash: await ctx.passwords.hash(otherPassword) },
      });
      const asB = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: a.user.cpf, password: otherPassword })
        .expect(200);
      expect(asB.body.user.id).toBe(b.user.id);
    });

    it('identificador inexistente e senha errada respondem igual (genérico)', async () => {
      const { user } = await createStaffUser(ctx, 'SELLER');
      const wrong = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: user.cpf, password: 'qualquer-coisa' });
      const unknown = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: '52998224725', password: 'qualquer-coisa' });
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect({ ...wrong.body, requestId: undefined }).toEqual({ ...unknown.body, requestId: undefined });
      expect(wrong.body).toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'Dados de acesso inválidos.' });
    });

    it('o documento completo nunca aparece na auditoria do login (só mascarado)', async () => {
      const { user } = await createStaffUser(ctx, 'SELLER');
      await anonymous(ctx).post('/auth/login').send({ identifier: user.cpf, password: 'errada-errada-9' }).expect(401);
      const rows = await ctx.prisma.auditLog.findMany({ where: { action: 'auth.login.failure' } });
      expect(JSON.stringify(rows)).not.toContain(user.cpf as string);
    });

    it('pessoa convidada (sem senha criada): 403 ACCOUNT_PENDING_INVITE', async () => {
      const invited = await createStaffUser(ctx, 'SELLER', { status: 'INVITED', passwordHash: null });
      const res = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: invited.user.cpf, password: 'Qualquer-Senha-1234' })
        .expect(403);
      expect(res.body.code).toBe('ACCOUNT_PENDING_INVITE');
    });
  });

  describe('falhas e bloqueio', () => {
    it('mensagem genérica: e-mail inexistente e senha errada são indistinguíveis; falha vai para a auditoria mascarada', async () => {
      const { user } = await createStaffUser(ctx, 'ADMIN');
      const wrongPassword = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: user.email, password: 'errada-errada' });
      const noUser = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: 'ninguem@exemplo.test', password: 'errada-errada' });
      expect(wrongPassword.status).toBe(401);
      expect(noUser.status).toBe(401);
      expect(wrongPassword.body.message).toBe(noUser.body.message);
      expect(wrongPassword.body.code).toBe('INVALID_CREDENTIALS');
      const failures = await ctx.prisma.auditLog.findMany({
        where: { action: 'auth.login.failure' },
        orderBy: { occurredAt: 'desc' },
        take: 2,
      });
      expect(failures.every((row) => row.outcome === 'FAILURE')).toBe(true);
      expect(JSON.stringify(failures)).not.toContain('ninguem@exemplo.test'); // só mascarado
    });

    it('bloqueia após 5 falhas (mesmo com a senha certa), exista o identificador ou não', async () => {
      const { user, password } = await createStaffUser(ctx, 'CREDENTIALER');
      for (let i = 0; i < 5; i++) {
        await anonymous(ctx)
          .post('/auth/login')
          .send({ identifier: user.email, password: 'senha-errada-x' })
          .expect(401);
      }
      const locked = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: user.email, password })
        .expect(429);
      expect(locked.body).toMatchObject({ code: 'ACCOUNT_LOCKED', statusCode: 429 });
      expect(locked.body.retryAfterSeconds).toBeGreaterThan(0);
      expect(locked.body.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
      expect(locked.headers['retry-after']).toBeTruthy();

      for (let i = 0; i < 5; i++) {
        await anonymous(ctx)
          .post('/auth/login')
          .send({ identifier: 'fantasma@exemplo.test', password: 'x-x-x-x-x' })
          .expect(401);
      }
      const ghost = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: 'fantasma@exemplo.test', password: 'x-x-x-x-x' })
        .expect(429);
      expect(ghost.body.code).toBe('ACCOUNT_LOCKED');

      // O contador só guarda hash do identificador.
      const keys = (await ctx.prisma.rateLimit.findMany()).map((row) => row.key);
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.join(' ')).not.toMatch(/exemplo\.test|@/);
    });

    it('login com sucesso zera as falhas do identificador', async () => {
      const { user, password } = await createStaffUser(ctx, 'CREDENTIALER');
      for (let i = 0; i < 3; i++)
        await anonymous(ctx)
          .post('/auth/login')
          .send({ identifier: user.email, password: 'senha-errada-y' })
          .expect(401);
      await anonymous(ctx).post('/auth/login').send({ identifier: user.email, password }).expect(200);
      for (let i = 0; i < 4; i++)
        await anonymous(ctx)
          .post('/auth/login')
          .send({ identifier: user.email, password: 'senha-errada-y' })
          .expect(401);
      await anonymous(ctx).post('/auth/login').send({ identifier: user.email, password }).expect(200);
    });

    it('pessoa bloqueada: senha correta -> 403 ACCOUNT_BLOCKED; senha errada continua 401', async () => {
      const { user, password } = await createStaffUser(ctx, 'CREDENTIALER', {
        status: 'BLOCKED',
        blockedAt: new Date(),
      });
      const ok = await anonymous(ctx).post('/auth/login').send({ identifier: user.email, password }).expect(403);
      expect(ok.body.code).toBe('ACCOUNT_BLOCKED');
      await anonymous(ctx).post('/auth/login').send({ identifier: user.email, password: 'errada-errada-1' }).expect(401);
      expect(await ctx.prisma.session.count({ where: { userId: user.id } })).toBe(0);
    });

    it('conta desativada: senha correta -> 403 ACCOUNT_DISABLED; senha errada continua 401', async () => {
      const { user, password } = await createStaffUser(ctx, 'CREDENTIALER', {
        status: 'DEACTIVATED',
        deactivatedAt: new Date(),
      });
      const ok = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: user.email, password })
        .expect(403);
      expect(ok.body.code).toBe('ACCOUNT_DISABLED');
      const wrong = await anonymous(ctx)
        .post('/auth/login')
        .send({ identifier: user.email, password: 'errada-errada-1' })
        .expect(401);
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
      expect(await ctx.prisma.session.count({ where: { userId: user.id } })).toBe(0);
    });

    it('corpo inválido: 422 VALIDATION_ERROR com detalhes por campo', async () => {
      const res = await anonymous(ctx).post('/auth/login').send({ identifier: '', password: '' }).expect(422);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details.map((d: { path: string }) => d.path).sort()).toEqual([
        'identifier',
        'password',
      ]);
    });
  });

  describe('sessão', () => {
    it('GET /auth/session: 401 sem cookie; com cookie devolve usuário, csrfToken estável e expiresAt', async () => {
      await anonymous(ctx).get('/auth/session').expect(401);
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const client = await loginAs(ctx, { identifier: user.email, password });
      const res = await client.get('/auth/session').expect(200);
      expect(res.body.user.id).toBe(user.id);
      expect(res.body.csrfToken).toBe(client.csrfToken);
    });

    it('logout: 204, sessão revogada e cookie limpo; reuso do cookie antigo -> 401; auditoria', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const client = await loginAs(ctx, { identifier: user.email, password });
      const res = await client.post('/auth/logout').expect(204);
      expect(cookieOf(res)).toMatch(/crd_session=;/);
      await client.get('/auth/session').expect(401);
      const row = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
      expect(row.revokedAt).toBeInstanceOf(Date);
      expect(row.revokedReason).toBe('logout');
      expect(
        await ctx.prisma.auditLog.count({ where: { action: 'auth.logout', actorUserId: user.id } }),
      ).toBe(1);
    });

    it('sessão revogada no servidor é recusada na hora', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const client = await loginAs(ctx, { identifier: user.email, password });
      await ctx.prisma.session.updateMany({
        where: { userId: user.id },
        data: { revokedAt: new Date(), revokedReason: 'teste' },
      });
      const res = await client.get('/auth/session').expect(401);
      expect(res.body.code).toBe('UNAUTHENTICATED');
    });

    it('pessoa bloqueada ou desativada perde o acesso na requisição seguinte', async () => {
      const { user, password } = await createStaffUser(ctx, 'CREDENTIALER');
      const client = await loginAs(ctx, { identifier: user.email, password });
      await ctx.prisma.user.update({ where: { id: user.id }, data: { status: 'DEACTIVATED', deactivatedAt: new Date() } });
      await client.get('/auth/session').expect(401);
    });

    it('expira por inatividade e pelo limite absoluto', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const idle = await loginAs(ctx, { identifier: user.email, password });
      await ctx.prisma.session.updateMany({
        where: { userId: user.id },
        data: { idleExpiresAt: new Date(Date.now() - 1000) },
      });
      await idle.get('/auth/session').expect(401);

      const absolute = await loginAs(ctx, { identifier: user.email, password });
      await ctx.prisma.session.updateMany({
        where: { userId: user.id, revokedAt: null, idleExpiresAt: { gt: new Date() } },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await absolute.get('/auth/session').expect(401);
    });

    it('TTL da equipe: 12h de inatividade e 72h absoluto', async () => {
      const staff = await createStaffUser(ctx, 'CREDENTIALER');
      await loginAs(ctx, { identifier: staff.user.email, password: staff.password });
      const row = await ctx.prisma.session.findFirstOrThrow({ where: { userId: staff.user.id } });
      expect({
        idle: Math.round((row.idleExpiresAt.getTime() - row.createdAt.getTime()) / 3_600_000),
        absolute: Math.round((row.expiresAt.getTime() - row.createdAt.getTime()) / 3_600_000),
      }).toEqual({ idle: 12, absolute: 72 });
    });

    it('renovação deslizante: no máximo 1x por minuto e nunca além do limite absoluto', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const client = await loginAs(ctx, { identifier: user.email, password });
      const before = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
      await client.get('/auth/session').expect(200);
      const same = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
      expect(same.idleExpiresAt.getTime()).toBe(before.idleExpiresAt.getTime()); // < 1 min: não escreve

      await ctx.prisma.session.update({
        where: { id: before.id },
        data: { idleExpiresAt: new Date(before.idleExpiresAt.getTime() - 5 * 60_000) },
      });
      await client.get('/auth/session').expect(200);
      const renewed = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
      expect(renewed.idleExpiresAt.getTime()).toBeGreaterThan(before.idleExpiresAt.getTime() - 60_000);
      expect(renewed.idleExpiresAt.getTime()).toBeLessThanOrEqual(renewed.expiresAt.getTime());
    });
  });

  describe('CSRF', () => {
    it('rota autenticada não segura exige X-CSRF-Token válido', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const client = await loginAs(ctx, { identifier: user.email, password });
      const missing = await client.agent.post(`${API}/auth/logout`).expect(403);
      expect(missing.body.code).toBe('CSRF_INVALID');
      const wrong = await client.agent
        .post(`${API}/auth/logout`)
        .set('X-CSRF-Token', 'x'.repeat(64))
        .expect(403);
      expect(wrong.body.code).toBe('CSRF_INVALID');
      await client.get('/auth/session').expect(200); // sessão intacta
      await client.post('/auth/logout').expect(204);
    });

    it('token CSRF de outra sessão não vale', async () => {
      const a = await createStaffUser(ctx, 'ADMIN');
      const b = await createStaffUser(ctx, 'ADMIN');
      const clientA = await loginAs(ctx, { identifier: a.user.email, password: a.password });
      const clientB = await loginAs(ctx, { identifier: b.user.email, password: b.password });
      await clientA.agent.post(`${API}/auth/logout`).set('X-CSRF-Token', clientB.csrfToken).expect(403);
    });

    it('Origin estranha é recusada, inclusive em rota pública; a da APP_URL passa', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const evil = await anonymous(ctx)
        .post('/auth/login')
        .set('Origin', 'https://evil.example')
        .send({ identifier: user.email, password })
        .expect(403);
      expect(evil.body.code).toBe('CSRF_INVALID');
      await anonymous(ctx)
        .post('/auth/login')
        .set('Origin', TEST_APP_URL)
        .send({ identifier: user.email, password })
        .expect(200);
    });

    it('Sec-Fetch-Site cross-site/same-site é recusado; same-origin passa', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      await anonymous(ctx)
        .post('/auth/login')
        .set('Sec-Fetch-Site', 'cross-site')
        .send({ identifier: user.email, password })
        .expect(403);
      await anonymous(ctx)
        .post('/auth/login')
        .set('Sec-Fetch-Site', 'same-site')
        .send({ identifier: user.email, password })
        .expect(403);
      await anonymous(ctx)
        .post('/auth/login')
        .set('Sec-Fetch-Site', 'same-origin')
        .send({ identifier: user.email, password })
        .expect(200);
    });

    it('métodos seguros não exigem CSRF', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN');
      const client = await loginAs(ctx, { identifier: user.email, password });
      await client.agent.get(`${API}/auth/session`).set('Origin', TEST_APP_URL).expect(200);
    });
  });

  describe('troca de senha obrigatória', () => {
    it('bloqueia as demais rotas, mas libera sessão e logout', async () => {
      const { user, password } = await createStaffUser(ctx, 'ADMIN', { mustChangePassword: true });
      const client = await loginAs(ctx, { identifier: user.email, password });
      expect(client.session.user.mustChangePassword).toBe(true);
      const blocked = await client.get('/events/current').expect(403);
      expect(blocked.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
      await client.get('/events').expect(403);
      await client.get('/auth/session').expect(200);
      await client.post('/auth/logout').expect(204);
    });
  });

  describe('autorização por perfil', () => {
    it('credenciador não acessa rota de administrador (403 FORBIDDEN)', async () => {
      const cred = await createStaffUser(ctx, 'CREDENTIALER');
      const credClient = await loginAs(ctx, { identifier: cred.user.email, password: cred.password });
      const res = await credClient.get('/events').expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
      await credClient.get('/audit-logs').expect(403);
      await credClient.get('/events/current').expect(200);
    });

    it('pessoa com vários perfis: vale QUALQUER um deles (SELLER + CREDENTIALER usa a rota do credenciamento)', async () => {
      const both = await createStaffUser(ctx, ['SELLER', 'CREDENTIALER']);
      const client = await loginAs(ctx, { identifier: both.user.email, password: both.password });
      expect(client.session.user.roles).toEqual(['SELLER', 'CREDENTIALER']);
      await client.get('/validations').expect(200);
      await client.get('/users').expect(403);
    });
  });

  describe('registro de acesso por pessoa e dia (diárias)', () => {
    it('grava uma linha por pessoa e dia (primeiro e último acesso, aparelho) mesmo com várias requisições', async () => {
      const { user, password } = await createStaffUser(ctx, 'SELLER');
      const client = await loginAs(ctx, { identifier: user.email, password });
      await client.get('/auth/session').set('User-Agent', 'Mozilla/5.0 (Linux; Android 14) Chrome/120').expect(200);
      await client.get('/auth/session').expect(200);
      await client.get('/events/current').expect(200);
      const rows = await ctx.prisma.staffAccessDay.findMany({ where: { userId: user.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.firstSeenAt).toBeInstanceOf(Date);
      expect(rows[0]?.day.toISOString().slice(0, 10)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });
});
