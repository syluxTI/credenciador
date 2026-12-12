import { Injectable } from '@nestjs/common';
import { hasAnyRole } from '@credenciador/shared';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { TeamScope } from './team-scope.service.js';

/** Dono do pedido: quem leva a tag e quem criou. */
export interface OrderOwnership {
  sellerId: string | null;
  createdById: string | null;
}

/**
 * Escopo de objeto dos pedidos (e, por derivação, dos comprovantes e aprovações). Sempre conferido no servidor.
 *
 *   canView   → ADMIN e CASHIER: todos · LEADER: os próprios e os do time · SELLER: os próprios
 *   canManage → editar itens/fechar/descartar: ADMIN · dono (tag ou criador) · líder do time do dono
 *
 * Retorna Promise: a checagem do time consulta o banco.
 */
@Injectable()
export class OrderAccessPolicy {
  constructor(
    private readonly prisma: PrismaService,
    private readonly team: TeamScope,
  ) {}

  async canView(user: AuthUser, order: OrderOwnership, tx: DbClient = this.prisma): Promise<boolean> {
    if (hasAnyRole(user.roles, ['ADMIN', 'CASHIER'])) return true;
    if (this.isOwner(user, order)) return true;
    return this.isLeaderOfOwner(user, order, tx);
  }

  async canManage(user: AuthUser, order: OrderOwnership, tx: DbClient = this.prisma): Promise<boolean> {
    if (hasAnyRole(user.roles, ['ADMIN'])) return true;
    if (this.isOwner(user, order)) return true;
    return this.isLeaderOfOwner(user, order, tx);
  }

  private isOwner(user: AuthUser, order: OrderOwnership): boolean {
    return order.sellerId === user.id || order.createdById === user.id;
  }

  private async isLeaderOfOwner(user: AuthUser, order: OrderOwnership, tx: DbClient): Promise<boolean> {
    if (!hasAnyRole(user.roles, ['LEADER'])) return false;
    const ownerIds = [order.sellerId, order.createdById].filter((id): id is string => id !== null);
    if (ownerIds.length === 0) return false;
    const members = await this.team.memberIds(user.id, tx);
    return ownerIds.some((id) => members.includes(id));
  }
}
