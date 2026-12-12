import type { CliContext } from '../context.js';

export interface CredentialRepairResult {
  /** Ingressos que não tinham credencial e passaram a ter. */
  issued: number;
  /** Credenciais existentes cujo hash do código curto foi regravado (HMAC, docs/04 §8.1). */
  rehashed: number;
}

/**
 * Manutenção das credenciais digitais: emite as que faltam e regrava `short_code_hash` com o HMAC atual
 * (o código exibido ao titular não muda — só o hash guardado). Idempotente; não apaga nenhum outro dado.
 */
export async function repairCredentials(ctx: CliContext): Promise<CredentialRepairResult> {
  const { prisma, tickets } = ctx;
  return prisma.$transaction(
    async (tx) => {
      const missing = await tx.ticket.findMany({ where: { digitalIssuedAt: null }, select: { id: true } });
      await tickets.issueForNewTickets(
        tx,
        missing.map((ticket) => ticket.id),
      );
      const issued = new Set(missing.map((ticket) => ticket.id));
      const existing = await tx.ticket.findMany({
        where: { digitalIssuedAt: { not: null } },
        select: { id: true, tokenNonce: true, tokenVersion: true, digitalIssuedAt: true, shortCodeHash: true },
      });
      let rehashed = 0;
      for (const ticket of existing) {
        if (issued.has(ticket.id)) continue;
        const shown = tickets.present(ticket);
        if (!shown) continue;
        const hash = tickets.hashShortCode(shown.shortCode);
        if (hash === ticket.shortCodeHash) continue;
        await tx.ticket.update({ where: { id: ticket.id }, data: { shortCodeHash: hash } });
        rehashed += 1;
      }
      return { issued: missing.length, rehashed };
    },
    { timeout: 120_000 },
  );
}
