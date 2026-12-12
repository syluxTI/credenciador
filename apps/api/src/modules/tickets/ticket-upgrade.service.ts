import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { Request } from 'express';
import type { AuthUser } from '../../common/auth/auth.types.js';

/**
 * Upgrade de ingresso: quando uma venda de upgrade é finalizada, atualiza a categoria
 * do ingresso do cliente para a nova categoria especificada no produto de upgrade.
 *
 * Produtos de upgrade são identificados por nome (ex: "Upgrade SILVER → GOLD").
 * O nome deve conter "→" ou "->" seguido da categoria de destino em MAIÚSCULAS.
 */
@Injectable()
export class TicketUpgradeService {
  private readonly logger = new Logger(TicketUpgradeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Aplica upgrades de ingresso para um pedido que foi pago/finalizado.
   * Procura por produtos de upgrade (identificados pelo nome) e atualiza os ingressos.
   */
  async applyUpgradesForOrder(orderId: string, user: AuthUser, request: Request): Promise<void> {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          customerId: true,
          eventId: true,
          items: {
            select: {
              product: { select: { id: true, name: true } },
              condition: true,
            },
          },
        },
      });

      if (!order) {
        this.logger.warn(`Pedido ${orderId} não encontrado para upgrade`);
        return;
      }

      // Identifica produtos de upgrade no pedido
      const upgrades = this.extractUpgrades(order.items.map((item) => item.product.name));

      if (upgrades.length === 0) {
        return; // Nenhum upgrade neste pedido
      }

      // Busca o ingresso principal do cliente para este evento
      const ticket = await this.prisma.ticket.findFirst({
        where: {
          customerId: order.customerId,
          eventId: order.eventId,
          status: { not: 'REVOKED' },
        },
        select: {
          id: true,
          categoryId: true,
          category: { select: { id: true, name: true } },
          customer: { select: { name: true } },
        },
        orderBy: { createdAt: 'asc' }, // Primeira inscrição
      });

      if (!ticket) {
        this.logger.warn(`Nenhum ingresso encontrado para upgrade do cliente ${order.customerId}`);
        return;
      }

      // Aplica cada upgrade
      for (const upgrade of upgrades) {
        await this.applyUpgrade(ticket.id, upgrade.targetCategory, {
          orderId: order.id,
          customerName: ticket.customer.name,
          fromCategory: ticket.category?.name ?? null,
        });
      }
    } catch (error) {
      this.logger.error(
        `Erro ao aplicar upgrades para o pedido ${orderId}: ${error instanceof Error ? error.message : 'erro desconhecido'}`,
      );
      // Não falha a transação de pedido se o upgrade falhar
    }
  }

  /**
   * Aplica um upgrade específico a um ingresso.
   * Encontra (ou cria) a categoria de destino e atualiza o ingresso.
   */
  private async applyUpgrade(
    ticketId: string,
    targetCategoryName: string,
    context: { orderId: string; customerName: string | null; fromCategory: string | null },
  ): Promise<void> {
    // Busca ou cria a categoria de destino
    const event = await this.prisma.ticket.findUnique({
      where: { id: ticketId },
      select: { eventId: true },
    });

    if (!event) return;

    const targetCategory = await this.prisma.ticketCategory.findFirst({
      where: {
        eventId: event.eventId,
        name: { equals: targetCategoryName, mode: 'insensitive' },
      },
    });

    if (!targetCategory) {
      this.logger.warn(
        `Categoria de destino "${targetCategoryName}" não encontrada para upgrade de ${ticketId}`,
      );
      return;
    }

    // Atualiza o ingresso com a nova categoria
    await this.prisma.ticket.update({
      where: { id: ticketId },
      data: { categoryId: targetCategory.id, updatedAt: new Date() },
    });

    this.logger.log(
      `Upgrade aplicado: ${context.customerName} (${context.fromCategory} → ${targetCategoryName}) [${context.orderId}]`,
    );
  }

  /**
   * Extrai informações de upgrade a partir dos nomes de produtos.
   * Procura por padrões como "Upgrade SILVER → GOLD" ou "Upgrade SILVER -> GOLD".
   * Retorna a categoria de destino.
   */
  private extractUpgrades(productNames: readonly string[]): Array<{ targetCategory: string }> {
    const upgrades: Array<{ targetCategory: string }> = [];

    for (const name of productNames) {
      const lowerName = name.toLowerCase();

      // Procura por "upgrade" no nome (pode estar em qualquer lugar)
      if (!lowerName.includes('upgrade')) {
        continue;
      }

      // Procura pelo separador → ou ->
      const match = name.match(/(?:→|->)\s*([A-Z]+)/);
      if (match && match[1]) {
        const targetCategory = match[1];
        // Valida se é uma categoria conhecida
        if (['SILVER', 'GOLD', 'VIP'].includes(targetCategory)) {
          upgrades.push({ targetCategory });
        }
      }
    }

    return upgrades;
  }
}
