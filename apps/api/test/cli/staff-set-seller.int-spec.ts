import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../../src/modules/audit/audit.service.js';
import { importStaff } from '../../src/cli/lib/staff-import.js';
import { setAllSeller } from '../../src/cli/lib/staff-set-seller.js';
import { createEvent, createStaffUser, createTestApp, type TestApp } from '../helpers/index.js';

describe('CLI: staff-set-seller (todos Vendedor, menos admin; libera os importados)', () => {
  let ctx: TestApp;
  let cli: { prisma: TestApp['prisma']; passwords: TestApp['passwords']; audit: AuditService };

  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
    cli = { prisma: ctx.prisma, passwords: ctx.passwords, audit: new AuditService(ctx.prisma) };
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('dry-run não grava; confirm troca perfis, libera só os importados e limpa líder', async () => {
    const admin = await createStaffUser(ctx, 'ADMIN');
    const leader = await createStaffUser(ctx, 'LEADER');
    const cashier = await createStaffUser(ctx, 'CASHIER');
    await ctx.prisma.user.update({ where: { id: cashier.user.id }, data: { leaderId: leader.user.id } });
    const manualBlocked = await createStaffUser(ctx, 'SELLER');
    await ctx.prisma.user.update({ where: { id: manualBlocked.user.id }, data: { status: 'BLOCKED', blockedAt: new Date() } });
    await importStaff(
      cli,
      { people: [{ row: 2, name: 'Prestador Importado', email: 'importado@prestador.com.br', phone: '61998123344', cpf: null }] },
      { dryRun: false, password: 'Prestador-Provisoria-2026' },
    );
    const imported = await ctx.prisma.user.findFirstOrThrow({ where: { email: 'importado@prestador.com.br' } });
    expect(imported).toMatchObject({ status: 'BLOCKED', roles: [] });

    const dry = await setAllSeller(cli, { dryRun: true });
    expect(dry).toMatchObject({ admins: 1, targets: 4, rolesChanged: 3, rolesUnchanged: 1, unblocked: 1, stillBlocked: 1, leaderCleared: 1 });
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: leader.user.id } })).roles).toEqual(['LEADER']);

    const done = await setAllSeller(cli, { dryRun: false });
    expect(done).toMatchObject({ rolesChanged: 3, unblocked: 1, stillBlocked: 1, leaderCleared: 1 });
    const get = (id: string) => ctx.prisma.user.findUniqueOrThrow({ where: { id } });
    expect((await get(admin.user.id)).roles).toEqual(['ADMIN']);
    expect((await get(leader.user.id)).roles).toEqual(['SELLER']);
    expect(await get(cashier.user.id)).toMatchObject({ roles: ['SELLER'], leaderId: null });
    expect(await get(manualBlocked.user.id)).toMatchObject({ roles: ['SELLER'], status: 'BLOCKED' });
    expect(await get(imported.id)).toMatchObject({ roles: ['SELLER'], status: 'ACTIVE', blockedAt: null, mustChangePassword: true });

    const audits = await ctx.prisma.auditLog.count({ where: { metadata: { path: ['source'], equals: 'staff-set-seller' } } });
    expect(audits).toBe(4); // perfis de líder, caixa (com a limpeza do líder) e importado + a liberação do importado
    const again = await setAllSeller(cli, { dryRun: false });
    expect(again).toMatchObject({ rolesChanged: 0, unblocked: 0, leaderCleared: 0 });
  });
});
