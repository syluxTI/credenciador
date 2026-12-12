/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateCpf } from '../../src/cli/document-generator.js';
import {
  anonymous,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
  type TestClient,
} from '../helpers/index.js';

let seq = 0;
const newPerson = (over: Record<string, unknown> = {}) => {
  seq += 1;
  return {
    name: `Fulana de Tal ${seq}`,
    cpf: generateCpf(),
    whatsapp: `5521${(970_000_000 + seq).toString()}`,
    roles: ['SELLER'],
    ...over,
  };
};

describe('equipe (F1): cadastro, convite, bloqueio e diárias', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let adminUser: Awaited<ReturnType<typeof createStaffUser>>;

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
    adminUser = await createStaffUser(ctx, 'ADMIN');
    admin = await loginAs(ctx, { identifier: adminUser.user.email, password: adminUser.password });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('só ADMIN: anônimo 401; os outros quatro perfis 403 em todas as rotas', async () => {
    await anonymous(ctx).get('/users').expect(401);
    for (const role of ['LEADER', 'CASHIER', 'SELLER', 'CREDENTIALER'] as const) {
      const person = await createStaffUser(ctx, role);
      const client = await loginAs(ctx, { identifier: person.user.email, password: person.password });
      for (const path of ['/users', '/users/leaders', `/users/${person.user.id}`, `/users/${person.user.id}/access-days`]) {
        expect((await client.get(path)).status, `${role} ${path}`).toBe(403);
      }
      expect((await client.post('/users').send(newPerson())).status).toBe(403);
      expect((await client.post(`/users/${person.user.id}/block`)).status).toBe(403);
    }
  });

  it('cria INVITED com nome de exibição derivado, convite gerado e auditoria sem o token', async () => {
    const res = await admin.post('/users').send(newPerson({ name: 'Mariana Costa Silva', roles: ['SELLER', 'CREDENTIALER'] })).expect(201);
    expect(res.body.user).toMatchObject({
      name: 'Mariana Costa Silva',
      displayName: 'Mariana S.',
      status: 'INVITED',
      roles: ['SELLER', 'CREDENTIALER'],
      photoUrl: null,
    });
    expect(res.body.user.pendingInviteExpiresAt).toBeTruthy();
    expect(res.body.user.cpf).toMatch(/^\d{11}$/); // o admin vê o CPF da equipe
    const token = (res.body.invite.url as string).split('#')[1] as string;
    const audit = await ctx.prisma.auditLog.findMany({ where: { entityId: res.body.user.id } });
    expect(audit.map((a) => a.action).sort()).toEqual(['user.created', 'user.invited']);
    expect(JSON.stringify(audit)).not.toContain(token);
    // a listagem nunca devolve o token do convite
    const list = await admin.get('/users?search=Mariana').expect(200);
    expect(JSON.stringify(list.body)).not.toContain(token);
  });

  it('valida: CPF inválido, perfil vazio e líder sem o perfil LEADER; CPF, WhatsApp e e-mail únicos', async () => {
    expect((await admin.post('/users').send(newPerson({ cpf: '11111111111' }))).status).toBe(422);
    expect((await admin.post('/users').send(newPerson({ roles: [] }))).status).toBe(422);
    const seller = await createStaffUser(ctx, 'SELLER');
    const bad = await admin.post('/users').send(newPerson({ leaderId: seller.user.id })).expect(422);
    expect(bad.body.details[0].path).toBe('leaderId');

    const first = newPerson({ email: 'unica@exemplo.test' });
    await admin.post('/users').send(first).expect(201);
    expect((await admin.post('/users').send(newPerson({ cpf: first.cpf }))).body.code).toBe('CPF_IN_USE');
    expect((await admin.post('/users').send(newPerson({ whatsapp: first.whatsapp }))).body.code).toBe('WHATSAPP_IN_USE');
    const dupEmail = await admin.post('/users').send(newPerson({ email: 'UNICA@exemplo.test' })).expect(409);
    expect(dupEmail.body.code).toBe('EMAIL_IN_USE');
  });

  it('lista com busca (nome, CPF, WhatsApp), filtros, ordenação, paginação e contagem por situação', async () => {
    const leader = await createStaffUser(ctx, 'LEADER', { name: 'Zélia Líder', displayName: 'Zélia L.' });
    const a = await createStaffUser(ctx, 'SELLER', { name: 'Abigail Teste', teamName: 'Time Busca', leaderId: leader.user.id });
    await createStaffUser(ctx, 'CASHIER', { name: 'Beto Bloqueado', status: 'BLOCKED', blockedAt: new Date() });

    const byName = await admin.get('/users?search=abigail').expect(200);
    expect(byName.body.items.map((u: { id: string }) => u.id)).toEqual([a.user.id]);
    const byCpf = await admin.get(`/users?search=${a.user.cpf}`).expect(200);
    expect(byCpf.body.items[0].id).toBe(a.user.id);
    const byWhats = await admin.get(`/users?search=${(a.user.whatsapp as string).slice(2)}`).expect(200);
    expect(byWhats.body.items[0].id).toBe(a.user.id);

    const byLeader = await admin.get(`/users?leaderId=${leader.user.id}`).expect(200);
    expect(byLeader.body.items).toHaveLength(1);
    expect(byLeader.body.items[0].leader).toMatchObject({ id: leader.user.id, displayName: 'Zélia L.' });
    expect((await admin.get('/users?role=LEADER')).body.items.every((u: { roles: string[] }) => u.roles.includes('LEADER'))).toBe(true);
    const blocked = await admin.get('/users?status=BLOCKED').expect(200);
    expect(blocked.body.items.every((u: { status: string }) => u.status === 'BLOCKED')).toBe(true);
    expect(blocked.body.counts.blocked).toBeGreaterThanOrEqual(1);
    expect(blocked.body.counts.active).toBeGreaterThanOrEqual(2);

    const page = await admin.get('/users?pageSize=2&page=2&sort=name&direction=asc').expect(200);
    expect(page.body.items).toHaveLength(2);
    expect(page.body.totalPages).toBeGreaterThan(1);
    expect((await admin.get('/users?pageSize=500')).status).toBe(422);
  });

  it('GET /users/leaders vem antes de /users/:id e só traz quem tem o perfil LEADER', async () => {
    const leader = await createStaffUser(ctx, 'LEADER');
    const res = await admin.get('/users/leaders').expect(200);
    expect(res.body.items.map((u: { id: string }) => u.id)).toContain(leader.user.id);
    expect((await admin.get('/users/not-a-uuid')).status).toBe(422);
    expect((await admin.get('/users/00000000-0000-7000-8000-000000000000')).status).toBe(404);
  });

  it('detalhe: diárias e números (check-ins, vendas pagas) da pessoa', async () => {
    const seller = await createStaffUser(ctx, ['SELLER', 'CREDENTIALER']);
    const client = await loginAs(ctx, { identifier: seller.user.email, password: seller.password });
    await client.get('/auth/session').expect(200);
    const detail = await admin.get(`/users/${seller.user.id}`).expect(200);
    expect(detail.body.accessDays).toHaveLength(1);
    expect(detail.body.stats).toEqual({ checkins: 0, paidOrders: 0, paidCents: 0 });
    const days = await admin.get(`/users/${seller.user.id}/access-days`).expect(200);
    expect(days.body.items[0]).toMatchObject({ day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  it('edita dados e perfis; troca de perfis vale na hora; PATCH vazio é recusado', async () => {
    const person = await createStaffUser(ctx, 'SELLER');
    const client = await loginAs(ctx, { identifier: person.user.email, password: person.password });
    await client.get('/validations').expect(403);
    const res = await admin
      .patch(`/users/${person.user.id}`)
      .send({ name: 'Nome Novo Completo', roles: ['SELLER', 'CREDENTIALER'], teamName: 'Time Novo' })
      .expect(200);
    expect(res.body).toMatchObject({ name: 'Nome Novo Completo', roles: ['SELLER', 'CREDENTIALER'], teamName: 'Time Novo' });
    await client.get('/validations').expect(200); // mesma sessão, perfil novo
    expect((await admin.patch(`/users/${person.user.id}`).send({})).status).toBe(422);
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'user.updated', entityId: person.user.id } });
    expect(JSON.stringify(audit.metadata)).not.toContain('Nome Novo Completo');
    expect(JSON.stringify(audit.metadata)).toContain('rolesTo');
  });

  it('bloquear derruba a sessão na hora, avisa pelo SSE, recusa login; desbloquear restaura', async () => {
    const person = await createStaffUser(ctx, 'SELLER');
    const client = await loginAs(ctx, { identifier: person.user.email, password: person.password });
    const received: string[] = [];
    let closed = false;
    const session = await ctx.prisma.session.findFirstOrThrow({ where: { userId: person.user.id } });
    ctx.realtime.subscribe({
      userId: person.user.id,
      sessionId: session.id,
      roles: ['SELLER'],
      sink: { write: (chunk) => received.push(chunk), close: () => (closed = true) },
    });

    const res = await admin.post(`/users/${person.user.id}/block`).expect(200);
    expect(res.body.status).toBe('BLOCKED');
    await client.get('/auth/session').expect(401);
    expect(received.join('')).toContain('event: sessao:encerrada');
    expect(received.join('')).toContain('"reason":"BLOCKED"');
    expect(closed).toBe(true);
    const blocked = await anonymous(ctx).post('/auth/login').send({ identifier: person.user.email, password: person.password }).expect(403);
    expect(blocked.body.code).toBe('ACCOUNT_BLOCKED');
    expect((await admin.post(`/users/${person.user.id}/block`)).status).toBe(409);

    const back = await admin.post(`/users/${person.user.id}/unblock`).expect(200);
    expect(back.body.status).toBe('ACTIVE');
    await anonymous(ctx).post('/auth/login').send({ identifier: person.user.email, password: person.password }).expect(200);
    expect(await ctx.prisma.auditLog.count({ where: { entityId: person.user.id, action: { in: ['user.blocked', 'user.unblocked'] } } })).toBe(2);
  });

  it('desativar mantém o histórico e derruba sessões; reativar volta; quem nunca criou senha volta INVITED', async () => {
    const person = await createStaffUser(ctx, 'CASHIER');
    const client = await loginAs(ctx, { identifier: person.user.email, password: person.password });
    const res = await admin.post(`/users/${person.user.id}/deactivate`).expect(200);
    expect(res.body.status).toBe('DEACTIVATED');
    await client.get('/auth/session').expect(401);
    const login = await anonymous(ctx).post('/auth/login').send({ identifier: person.user.email, password: person.password }).expect(403);
    expect(login.body.code).toBe('ACCOUNT_DISABLED');
    expect((await admin.post(`/users/${person.user.id}/reactivate`).expect(200)).body.status).toBe('ACTIVE');

    const created = await admin.post('/users').send(newPerson()).expect(201);
    await admin.post(`/users/${created.body.user.id}/deactivate`).expect(200);
    expect((await admin.post(`/users/${created.body.user.id}/reactivate`).expect(200)).body.status).toBe('INVITED');
    // pessoa desativada não recebe convite
    await admin.post(`/users/${created.body.user.id}/deactivate`).expect(200);
    expect((await admin.post(`/users/${created.body.user.id}/invite`)).body.code).toBe('INVITE_NOT_ALLOWED');
  });

  it('cadastro em lote (CSV): cria INVITED, pula CPF já existente, relata erros por linha', async () => {
    const existing = await createStaffUser(ctx, 'SELLER');
    const lote = await createStaffUser(ctx, 'LEADER');
    await ctx.prisma.user.update({ where: { id: lote.user.id }, data: { teamName: 'Time Lote' } });
    const p1 = newPerson();
    const p2 = newPerson();
    const csv = [
      'Nome;CPF;WhatsApp;Perfil;Time',
      `${p1.name};${p1.cpf};${p1.whatsapp};Vendedor, Credenciador;Time Lote`,
      `${p2.name};${p2.cpf};${p2.whatsapp};Caixa;`,
      `Duplicado;${existing.user.cpf};5521988880000;Vendedor;`,
      `Sem CPF;123;5521988880001;Vendedor;`,
      `Perfil Ruim;${generateCpf()};5521988880002;Chefe;`,
    ].join('\n');
    const res = await admin.post('/users/batch').attach('file', Buffer.from(csv, 'utf8'), 'equipe.csv').expect(200);
    expect(res.body.created).toBe(2);
    expect(res.body.skipped).toBe(1);
    expect(res.body.errors.map((e: { rowNumber: number }) => e.rowNumber)).toEqual([5, 6]);
    expect(res.body.users.map((u: { status: string }) => u.status)).toEqual(['INVITED', 'INVITED']);
    expect(res.body.users[0].roles.sort()).toEqual(['CREDENTIALER', 'SELLER']);
    expect(res.body.users[0].teamName).toBe('Time Lote');
    expect(await ctx.prisma.staffInvite.count({ where: { userId: res.body.users[0].id } })).toBe(0); // convites saem um a um
    expect((await admin.post('/users/batch')).status).toBe(422);
  });

  it('lote: a coluna Time liga o vendedor ao líder (leaderId); time sem líder é erro da linha', async () => {
    const lead = await createStaffUser(ctx, 'LEADER');
    await ctx.prisma.user.update({ where: { id: lead.user.id }, data: { teamName: 'Time Ácido Teste' } });
    const p1 = newPerson();
    const p2 = newPerson();
    const csv = [
      'Nome;CPF;WhatsApp;Perfil;Time',
      `${p1.name};${p1.cpf};${p1.whatsapp};Vendedor;time acido teste`,
      `${p2.name};${p2.cpf};${p2.whatsapp};Vendedor;Time Inexistente`,
    ].join('\n');
    const res = await admin.post('/users/batch').attach('file', Buffer.from(csv, 'utf8'), 'equipe.csv').expect(200);
    expect(res.body.created).toBe(1);
    expect(res.body.errors.map((e: { rowNumber: number }) => e.rowNumber)).toEqual([3]);
    const row = await ctx.prisma.user.findUniqueOrThrow({ where: { id: res.body.users[0].id } });
    expect(row.leaderId).toBe(lead.user.id);
  });
  it('SELF_ACTION_FORBIDDEN e LAST_ADMIN: nunca sobra o sistema sem admin ativo', async () => {
    const other = await createStaffUser(ctx, 'ADMIN');
    // a si mesmo
    expect((await admin.post(`/users/${adminUser.user.id}/block`)).body.code).toBe('SELF_ACTION_FORBIDDEN');
    expect((await admin.post(`/users/${adminUser.user.id}/deactivate`)).body.code).toBe('SELF_ACTION_FORBIDDEN');
    expect((await admin.patch(`/users/${adminUser.user.id}`).send({ roles: ['SELLER'] })).body.code).toBe('SELF_ACTION_FORBIDDEN');

    // tira o admin extra do caminho até restar só quem executa: o outro admin vira o "último" do ponto de vista do ator
    const otherClient = await loginAs(ctx, { identifier: other.user.email, password: other.password });
    await admin.post(`/users/${other.user.id}/deactivate`).expect(200);
    await otherClient.get('/auth/session').expect(401);
    // só resta 1 admin ativo (o ator): bloquear qualquer outro admin ativo não existe; criar e rebaixar concorrentemente:
    const a = await createStaffUser(ctx, 'ADMIN');
    const b = await createStaffUser(ctx, 'ADMIN');
    const ca = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const cb = await loginAs(ctx, { identifier: b.user.email, password: b.password });
    // desativa os demais admins ativos para sobrarem só a e b
    await ctx.prisma.user.updateMany({
      where: { roles: { has: 'ADMIN' }, id: { notIn: [a.user.id, b.user.id] } },
      data: { status: 'DEACTIVATED', deactivatedAt: new Date() },
    });
    const results = await Promise.all([
      ca.post(`/users/${b.user.id}/deactivate`),
      cb.post(`/users/${a.user.id}/deactivate`),
    ]);
    // um dos dois vence; o outro encontra o desativado já fora (401) ou LAST_ADMIN (409): nunca os dois passam
    expect(results.filter((r) => r.status === 200).length).toBe(1);
    const activeAdmins = await ctx.prisma.user.count({ where: { roles: { has: 'ADMIN' }, status: 'ACTIVE' } });
    expect(activeAdmins).toBeGreaterThanOrEqual(1);
  });

});
