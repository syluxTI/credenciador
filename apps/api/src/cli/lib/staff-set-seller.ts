import type { CliContext } from '../context.js';

export interface StaffSetSellerResult {
  dryRun: boolean;
  /** Pessoas com ADMIN: ficam como estão. */
  admins: number;
  /** Demais pessoas (alvo). */
  targets: number;
  rolesChanged: number;
  rolesUnchanged: number;
  /** Prestadores da importação (staff-import) que estavam bloqueados e foram liberados. */
  unblocked: number;
  /** Bloqueados que NÃO vieram da importação: continuam bloqueados (bloqueio decidido pelo admin). */
  stillBlocked: number;
  /** Líder deixou de ser líder: o vínculo de equipe é limpo. */
  leaderCleared: number;
}

const ACTOR = { label: 'CLI staff-set-seller' } as const;

/**
 * Todos, menos quem tem ADMIN, ficam só com o perfil Vendedor (SELLER). Os prestadores criados pelo staff-import que
 * estão bloqueados são liberados (ACTIVE, ou INVITED se não têm senha). Bloqueio feito pelo admin em outras pessoas é
 * mantido. Vínculo com líder que deixou de ser líder é limpo. Tudo auditado; o resumo só traz contagens.
 */
export async function setAllSeller(
  ctx: Pick<CliContext, 'prisma' | 'audit'>,
  options: { dryRun: boolean },
): Promise<StaffSetSellerResult> {
  const { prisma, audit } = ctx;
  return prisma.$transaction(
    async (tx) => {
      const users = await tx.user.findMany({
        select: { id: true, roles: true, status: true, passwordHash: true, leaderId: true },
      });
      const admins = users.filter((u) => u.roles.includes('ADMIN'));
      const targets = users.filter((u) => !u.roles.includes('ADMIN'));
      const imported = new Set(
        (
          await tx.auditLog.findMany({
            where: { action: 'user.created', metadata: { path: ['source'], equals: 'staff-import' } },
            select: { entityId: true },
          })
        ).map((a) => a.entityId),
      );
      // Depois da troca, só admin com perfil LEADER continua líder.
      const leaders = new Set(admins.filter((u) => u.roles.includes('LEADER')).map((u) => u.id));

      const result: StaffSetSellerResult = {
        dryRun: options.dryRun,
        admins: admins.length,
        targets: targets.length,
        rolesChanged: 0,
        rolesUnchanged: 0,
        unblocked: 0,
        stillBlocked: 0,
        leaderCleared: 0,
      };

      for (const user of targets) {
        const changeRoles = !(user.roles.length === 1 && user.roles[0] === 'SELLER');
        const clearLeader = user.leaderId !== null && !leaders.has(user.leaderId);
        const unblock = user.status === 'BLOCKED' && imported.has(user.id);
        if (changeRoles) result.rolesChanged++;
        else result.rolesUnchanged++;
        if (clearLeader) result.leaderCleared++;
        if (unblock) result.unblocked++;
        else if (user.status === 'BLOCKED') result.stillBlocked++;
        if (options.dryRun || (!changeRoles && !clearLeader && !unblock)) continue;

        // Perfil antes do status: o banco só aceita conta ativa com perfil.
        if (changeRoles || clearLeader) {
          await tx.user.update({
            where: { id: user.id },
            data: { ...(changeRoles ? { roles: ['SELLER'] } : {}), ...(clearLeader ? { leaderId: null } : {}) },
          });
          await audit.record(
            {
              action: 'user.updated',
              outcome: 'SUCCESS',
              actor: ACTOR,
              entityType: 'user',
              entityId: user.id,
              metadata: {
                fields: [...(changeRoles ? ['roles'] : []), ...(clearLeader ? ['leaderId'] : [])],
                ...(changeRoles ? { rolesFrom: user.roles, rolesTo: ['SELLER'] } : {}),
                source: 'staff-set-seller',
              },
            },
            tx,
          );
        }
        if (unblock) {
          await tx.user.update({
            where: { id: user.id },
            data: { status: user.passwordHash ? 'ACTIVE' : 'INVITED', blockedAt: null },
          });
          await audit.record(
            {
              action: 'user.unblocked',
              outcome: 'SUCCESS',
              actor: ACTOR,
              entityType: 'user',
              entityId: user.id,
              metadata: { source: 'staff-set-seller' },
            },
            tx,
          );
        }
      }
      return result;
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
}

export function summarizeSetSeller(r: StaffSetSellerResult): string[] {
  return [
    r.dryRun ? 'SIMULAÇÃO (--dry-run): nada foi gravado.' : 'Aplicado.',
    `admins mantidos como estão: ${r.admins}`,
    `demais pessoas: ${r.targets}`,
    `perfil trocado para Vendedor: ${r.rolesChanged} (já eram só Vendedor: ${r.rolesUnchanged})`,
    `prestadores importados liberados: ${r.unblocked}`,
    `bloqueados que não vieram da importação (continuam bloqueados): ${r.stillBlocked}`,
    `vínculos com líder limpos: ${r.leaderCleared}`,
  ];
}
