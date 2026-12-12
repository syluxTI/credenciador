import { Injectable } from '@nestjs/common';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';

/** "Time" de um líder = pessoas com `leader_id` igual a ele (desativados continuam: vendas seguem creditadas). */
@Injectable()
export class TeamScope {
  constructor(private readonly prisma: PrismaService) {}

  /** Ids dos membros do time (sem o próprio líder). */
  async memberIds(leaderId: string, tx: DbClient = this.prisma): Promise<string[]> {
    const rows = await tx.user.findMany({ where: { leaderId }, select: { id: true } });
    return rows.map((row) => row.id);
  }

  /** Ids do time incluindo o próprio líder (escopo de relatórios e aprovações). */
  async memberIdsWithLeader(leaderId: string, tx: DbClient = this.prisma): Promise<string[]> {
    return [leaderId, ...(await this.memberIds(leaderId, tx))];
  }

  /** `userId` pertence ao time de `leaderId`? */
  async isMember(leaderId: string, userId: string, tx: DbClient = this.prisma): Promise<boolean> {
    return (await tx.user.count({ where: { id: userId, leaderId } })) > 0;
  }
}
