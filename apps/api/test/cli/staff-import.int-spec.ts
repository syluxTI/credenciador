/* eslint-disable @typescript-eslint/no-unsafe-member-access -- corpo das respostas do supertest é `any` */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditService } from '../../src/modules/audit/audit.service.js';
import { importStaff, summarizeStaffImport } from '../../src/cli/lib/staff-import.js';
import {
  anonymous,
  createEvent,
  createStaffUser,
  createTestApp,
  loginAs,
  type TestApp,
} from '../helpers/index.js';

const PASSWORD = 'Prestador-Provisoria-2026';
const VALID_CPF = '52998224725';
const people = [
  { row: 2, name: 'admin', email: 'x@admin.com', phone: null, cpf: '00000000000' }, // exemplo
  {
    row: 3,
    name: '  Maria   das  Dores Souza ',
    email: ' Maria@Prestador.com.br ',
    phone: '(61) 99812-3344',
    cpf: '529.982.247-25',
  },
  {
    row: 4,
    name: 'João Repetido',
    email: 'maria@prestador.com.br',
    phone: '21 98888-0001',
    cpf: '111.111.111-11',
  }, // e-mail repetido; CPF inválido
  { row: 5, name: 'Sem Acesso', email: null, phone: '123', cpf: null },
  { row: 6, name: 'Já Existe', email: 'existente@empresa.com.br', phone: null, cpf: null },
];

describe('CLI: staff-import (prestadores sem perfil e bloqueados)', () => {
  let ctx: TestApp;
  let cli: Pick<Parameters<typeof importStaff>[0], 'prisma' | 'passwords' | 'audit'>;

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
    cli = { prisma: ctx.prisma, passwords: ctx.passwords, audit: new AuditService(ctx.prisma) };
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('recusa senha provisória fraca', async () => {
    await expect(importStaff(cli, { people }, { dryRun: true, password: 'senha123' })).rejects.toThrow(
      /STAFF_TEMP_PASSWORD/,
    );
  });

  it('--dry-run não grava; o resumo não traz dado pessoal', async () => {
    const existing = await ctx.prisma.user.create({
      data: {
        roles: ['SELLER'],
        status: 'ACTIVE',
        name: 'Existente Original',
        displayName: 'Existente O.',
        email: 'existente@empresa.com.br',
        passwordHash: 'x',
      },
    });
    const before = await ctx.prisma.user.count();
    const dry = await importStaff(cli, { people }, { dryRun: true, password: PASSWORD });
    expect(await ctx.prisma.user.count()).toBe(before);
    expect(dry).toMatchObject({
      created: [3, 4],
      existing: [6],
      ignored: [2],
      noAccess: [5],
      invalidCpf: [4],
      invalidPhone: [5],
    });
    const text = summarizeStaffImport(dry).join('\n');
    for (const secret of ['Maria', 'prestador.com.br', '99812', '52998224725', 'Souza'])
      expect(text).not.toContain(secret);
    expect(existing.id).toBeTruthy();
  });

  it('cria bloqueado, sem perfil, com troca de senha; normaliza, anula repetidos/CPF inválido; é idempotente', async () => {
    const logs = vi.spyOn(console, 'log');
    const result = await importStaff(cli, { people }, { dryRun: false, password: PASSWORD });
    expect(result.created).toEqual([3, 4]);
    expect(result.repeated).toEqual([{ row: 4, fields: ['email'] }]);
    expect(logs).not.toHaveBeenCalled(); // a lib não imprime; só o resumo

    const maria = await ctx.prisma.user.findFirstOrThrow({ where: { email: 'maria@prestador.com.br' } });
    expect(maria).toMatchObject({
      name: 'Maria das Dores Souza',
      displayName: 'Maria S.',
      roles: [],
      status: 'BLOCKED',
      cpf: VALID_CPF,
      whatsapp: '5561998123344',
      mustChangePassword: true,
      temporaryPasswordExpiresAt: null,
      passwordChangedAt: null,
    });
    expect(maria.blockedAt).not.toBeNull();
    expect(await ctx.passwords.verify(maria.passwordHash as string, PASSWORD)).toBe(true);

    const joao = await ctx.prisma.user.findFirstOrThrow({ where: { name: 'João Repetido' } });
    expect(joao).toMatchObject({
      email: null,
      cpf: null,
      whatsapp: '5521988880001',
      status: 'BLOCKED',
      roles: [],
    });

    const original = await ctx.prisma.user.findFirstOrThrow({ where: { email: 'existente@empresa.com.br' } });
    expect(original).toMatchObject({
      name: 'Existente Original',
      status: 'ACTIVE',
      roles: ['SELLER'],
      passwordHash: 'x',
    });
    expect(await ctx.prisma.user.findFirst({ where: { name: { in: ['Sem Acesso', 'admin'] } } })).toBeNull();

    const audits = await ctx.prisma.auditLog.findMany({
      where: { action: 'user.created', entityId: { in: [maria.id, joao.id] } },
    });
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain('Maria');
    expect(audits[0]?.metadata).toMatchObject({ source: 'staff-import' });

    const again = await importStaff(cli, { people }, { dryRun: false, password: PASSWORD });
    expect(again).toMatchObject({ created: [], existing: [3, 4, 6] });
    expect(await ctx.prisma.user.count({ where: { status: 'BLOCKED' } })).toBe(2);
    logs.mockRestore();
  });

  it('login bloqueado (403); com perfil e desbloqueio o login funciona e exige troca de senha', async () => {
    const adminUser = await createStaffUser(ctx, 'ADMIN');
    const admin = await loginAs(ctx, { identifier: adminUser.user.email, password: adminUser.password });
    const maria = await ctx.prisma.user.findFirstOrThrow({ where: { email: 'maria@prestador.com.br' } });

    const denied = await anonymous(ctx)
      .post('/auth/login')
      .send({ identifier: '61998123344', password: PASSWORD })
      .expect(403);
    expect(denied.body.code).toBe('ACCOUNT_BLOCKED');

    // Liberar antes de definir o perfil: recusado com mensagem clara (o banco também exige perfil em conta ativa).
    const early = await admin.post(`/users/${maria.id}/unblock`).expect(409);
    expect(early.body.message).toContain('Defina o perfil');

    await admin
      .patch(`/users/${maria.id}`)
      .send({ roles: ['SELLER'] })
      .expect(200);
    await admin.post(`/users/${maria.id}/unblock`).expect(200);
    const login = await anonymous(ctx)
      .post('/auth/login')
      .send({ identifier: '529.982.247-25', password: PASSWORD })
      .expect(200);
    expect(login.body.user).toMatchObject({ roles: ['SELLER'], mustChangePassword: true });
  });
});
