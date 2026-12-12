/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- o corpo das respostas do supertest é `any`; os testes o inspecionam livremente */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { createStaffUser, createTestApp, loginAs, type TestApp, type TestClient } from './helpers/index.js';

describe('auditoria', () => {
  let ctx: TestApp;
  let admin: TestClient;
  let adminId: string;
  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await createStaffUser(ctx, 'ADMIN');
    adminId = a.user.id;
    admin = await loginAs(ctx, { identifier: a.user.email, password: a.password });
    const audit = ctx.app.get(AuditService);
    for (let i = 0; i < 25; i++) {
      await audit.record({
        action: i % 2 ? 'ticket.validation.approved' : 'ticket.validation.duplicate',
        outcome: 'SUCCESS',
        entityType: 'ticket',
        entityId: `t-${i}`,
      });
    }
    await audit.record({
      action: 'user.created',
      outcome: 'SUCCESS',
      actor: { userId: adminId, roles: ['ADMIN'], label: 'Admin' },
    });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('GET /audit-logs só para ADMIN', async () => {
    const c = await createStaffUser(ctx, 'CREDENTIALER');
    const cred = await loginAs(ctx, { identifier: c.user.email, password: c.password });
    await cred.get('/audit-logs').expect(403);
    const res = await admin.get('/audit-logs').expect(200);
    expect(res.body).toMatchObject({
      page: 1,
      pageSize: 20,
      total: expect.any(Number),
      totalPages: expect.any(Number),
    });
    expect(res.body.items).toHaveLength(20);
  });

  it('pagina, ordena do mais recente e filtra por prefixo de ação, ator e entidade', async () => {
    const page2 = await admin.get('/audit-logs?page=2&pageSize=10').expect(200);
    expect(page2.body.page).toBe(2);
    expect(page2.body.items).toHaveLength(10);

    const all = await admin.get('/audit-logs?pageSize=100').expect(200);
    const dates = all.body.items.map((i: { occurredAt: string }) => i.occurredAt);
    expect([...dates].sort().reverse()).toEqual(dates);

    const prefix = await admin.get('/audit-logs?action=ticket.validation.&pageSize=100').expect(200);
    expect(prefix.body.total).toBe(25);
    expect(
      prefix.body.items.every((i: { action: string }) => i.action.startsWith('ticket.validation.')),
    ).toBe(true);

    const exact = await admin.get('/audit-logs?action=user.created').expect(200);
    expect(exact.body.items[0]).toMatchObject({
      action: 'user.created',
      actor: { userId: adminId, roles: ['ADMIN'], label: 'Admin' },
    });

    const byEntity = await admin.get('/audit-logs?entityType=ticket&entityId=t-3').expect(200);
    expect(byEntity.body.total).toBe(1);
    const future = await admin
      .get(`/audit-logs?from=${encodeURIComponent('2999-01-01T00:00:00Z')}`)
      .expect(200);
    expect(future.body.total).toBe(0);
    await admin.get('/audit-logs?pageSize=1000').expect(422);
  });

  it('saneia metadata: sem segredo, token, código nem documento completo', async () => {
    const audit = ctx.app.get(AuditService);
    await audit.record({
      action: 'customer.updated',
      outcome: 'SUCCESS',
      entityType: 'customer',
      metadata: {
        password: 'senha-em-claro',
        token: 'abc',
        code: '123456',
        qrPayload: 'CRD1:AAAA',
        document: '52998224725',
        nested: { cpf: '529.982.247-25', authorization: 'Bearer x', ok: 'visível', texto: '529.982.247-25' },
        longo: 'x'.repeat(2000),
      },
    });
    const row = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: 'customer.updated' } });
    const text = JSON.stringify(row.metadata);
    expect(text).not.toMatch(/senha-em-claro|CRD1|123456|Bearer|52998224725|529\.982\.247-25/);
    expect(row.metadata).toMatchObject({
      documentMasked: '***.982.247-**',
      nested: { ok: 'visível', documentMasked: '***.982.247-**', texto: '***.982.247-**' },
    });
    expect(String((row.metadata as { longo: string }).longo).length).toBeLessThan(600);
  });

  it('aceita o cliente de uma transação (some junto com o rollback)', async () => {
    const audit = ctx.app.get(AuditService);
    await expect(
      ctx.prisma.$transaction(async (tx) => {
        await audit.record({ action: 'user.blocked', outcome: 'SUCCESS' }, tx);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await ctx.prisma.auditLog.count({ where: { action: 'user.blocked' } })).toBe(0);
  });
});
