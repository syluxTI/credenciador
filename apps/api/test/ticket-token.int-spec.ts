import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvent, createTestApp, createTicket, type TestApp } from './helpers/index.js';

describe('TicketTokenService com o banco', () => {
  let ctx: TestApp;
  beforeAll(async () => {
    ctx = await createTestApp();
    await createEvent(ctx);
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('issue grava só nonce e hashes (nunca o token) e é idempotente', async () => {
    const { ticket } = await createTicket(ctx);
    await ctx.prisma.$transaction((tx) => ctx.tickets.issue(tx, ticket.id));
    const issued = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(issued.tokenNonce).toHaveLength(16);
    expect(issued.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(issued.shortCodeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(issued.digitalIssuedAt).toBeInstanceOf(Date);
    expect(issued.tokenVersion).toBe(0);

    const presentation = ctx.tickets.present(issued);
    expect(presentation).not.toBeNull();
    expect(ctx.tickets.hashToken(presentation?.qrPayload ?? '')).toBe(issued.tokenHash);
    expect(ctx.tickets.hashShortCode(presentation?.shortCode ?? '')).toBe(issued.shortCodeHash);
    expect(JSON.stringify(issued)).not.toContain((presentation?.qrPayload ?? '').slice(5));

    await ctx.prisma.$transaction((tx) => ctx.tickets.issue(tx, ticket.id)); // idempotente
    const again = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(again.tokenHash).toBe(issued.tokenHash);
    expect(Buffer.from(again.tokenNonce ?? []).equals(Buffer.from(issued.tokenNonce ?? []))).toBe(true);
  });

  it('reissue incrementa a versão, troca nonce/token/código e invalida o QR anterior', async () => {
    const { ticket, credential } = await createTicket(ctx, { digital: true });
    await ctx.prisma.$transaction((tx) => ctx.tickets.reissue(tx, ticket.id));
    const after = await ctx.prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
    expect(after.tokenVersion).toBe(ticket.tokenVersion + 1);
    expect(after.tokenHash).not.toBe(ticket.tokenHash);
    const fresh = ctx.tickets.present(after);
    expect(fresh?.qrPayload).not.toBe(credential?.qrPayload);
    expect(fresh?.shortCode).not.toBe(credential?.shortCode);
    // o QR antigo não corresponde mais a nenhum hash do ingresso
    expect(ctx.tickets.hashToken(credential?.qrPayload ?? '')).not.toBe(after.tokenHash);
    expect(ctx.tickets.hashToken(fresh?.qrPayload ?? '')).toBe(after.tokenHash);
  });

  it('dois ingressos nunca compartilham token nem código', async () => {
    const a = await createTicket(ctx, { digital: true });
    const b = await createTicket(ctx, { digital: true });
    expect(a.credential?.qrPayload).not.toBe(b.credential?.qrPayload);
    expect(a.ticket.tokenHash).not.toBe(b.ticket.tokenHash);
  });
});
