import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  normalizeSearchText,
  type ListTicketsQuery,
  type Paginated,
  type RevokeTicketRequest,
  type TicketDetail,
  type TicketListItem,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { TicketTokenService } from '../../core/ticket-token.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { type TxClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from '../events/events.service.js';
import {
  ticketInclude,
  toTicketDetail,
  toTicketListItem,
  toValidationItem,
  validationInclude,
} from './ticket-mappers.js';

const MAX_DETAIL_VALIDATIONS = 200;

/** Prefixo de documento (CPF ou CNPJ alfanumérico) a partir do termo digitado, ou null. */
export function documentPrefixOf(term: string): string | null {
  const cleaned = term.replace(/[.\-/\s]/g, '').toUpperCase();
  return /^[0-9A-Z]{3,14}$/.test(cleaned) && /\d/.test(cleaned) ? cleaned : null;
}

@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
    private readonly tokens: TicketTokenService,
  ) {}

  async list(query: ListTicketsQuery): Promise<Paginated<TicketListItem>> {
    const event = await this.events.resolve(query.eventId);
    const where: Prisma.TicketWhereInput = {
      eventId: event.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.source ? { source: query.source } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.importId ? { importId: query.importId } : {}),
      ...(query.digital === undefined ? {} : { digitalIssuedAt: query.digital ? { not: null } : null }),
    };
    if (query.search) {
      const name = normalizeSearchText(query.search);
      const prefix = documentPrefixOf(query.search);
      const raw = query.search.trim();
      where.OR = [
        ...(name.length >= 2 ? [{ customer: { nameSearch: { contains: name } } }] : []),
        ...(prefix ? [{ customer: { document: { startsWith: prefix } } }] : []),
        { externalOrderId: { contains: raw, mode: 'insensitive' as const } },
        { externalTicketId: { startsWith: raw, mode: 'insensitive' as const } },
      ];
    }
    const dir = query.direction;
    const orderBy: Prisma.TicketOrderByWithRelationInput[] =
      query.sort === 'customerName'
        ? [{ customer: { nameSearch: dir } }, { id: 'asc' }]
        : query.sort === 'validatedAt'
          ? [{ validatedAt: { sort: dir, nulls: 'last' } }, { id: 'asc' }]
          : [{ createdAt: dir }, { id: 'asc' }];
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        orderBy,
        include: ticketInclude,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return buildPaginated(rows.map(toTicketListItem), total, query.page, query.pageSize);
  }

  async detail(id: string): Promise<TicketDetail> {
    return this.loadDetail(this.prisma, id);
  }

  private async loadDetail(db: TxClient | PrismaService, id: string): Promise<TicketDetail> {
    const ticket = await db.ticket.findUnique({ where: { id }, include: ticketInclude });
    if (!ticket) throw new AppException('NOT_FOUND', 404, 'Ingresso não encontrado.');
    const validations = await db.ticketValidation.findMany({
      where: { ticketId: id },
      include: validationInclude,
      orderBy: { createdAt: 'desc' },
      take: MAX_DETAIL_VALIDATIONS,
    });
    return toTicketDetail(
      ticket,
      validations.map((v) => toValidationItem(v, ticket.customer)),
    );
  }

  /** 404 se o ingresso não existe; 409 se existe mas o estado não permite a operação. */
  private async stateConflict(tx: TxClient, id: string, message: string): Promise<never> {
    const exists = await tx.ticket.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new AppException('NOT_FOUND', 404, 'Ingresso não encontrado.');
    throw new AppException('TICKET_INVALID_STATE', 409, message);
  }

  private actor(user: AuthUser) {
    return { userId: user.id, roles: user.roles, label: user.name };
  }

  /** PENDING → REVOKED. UPDATE condicional: não corre com a validação na porta (VALIDATED é terminal). */
  async revoke(id: string, input: RevokeTicketRequest, user: AuthUser, request: Request): Promise<TicketDetail> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.ticket.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          status: 'REVOKED',
          revokedAt: new Date(),
          revokedReason: input.reason,
          revokedById: user.id,
          revokedImportId: null,
        },
      });
      if (count === 0) {
        await this.stateConflict(
          tx,
          id,
          'Só é possível revogar ingressos ainda não utilizados e autorizados.',
        );
      }
      const ticket = await tx.ticket.findUniqueOrThrow({ where: { id }, select: { eventId: true } });
      await this.audit.record(
        {
          action: 'ticket.revoked',
          outcome: 'SUCCESS',
          actor: this.actor(user),
          entityType: 'ticket',
          entityId: id,
          eventId: ticket.eventId,
          metadata: { reason: input.reason },
          request,
        },
        tx,
      );
      return this.loadDetail(tx, id);
    });
  }

  /** REVOKED → PENDING. */
  async restore(id: string, user: AuthUser, request: Request): Promise<TicketDetail> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.ticket.updateMany({
        where: { id, status: 'REVOKED' },
        data: { status: 'PENDING', revokedAt: null, revokedReason: null, revokedById: null, revokedImportId: null },
      });
      if (count === 0) await this.stateConflict(tx, id, 'Só é possível restaurar ingressos revogados.');
      const ticket = await tx.ticket.findUniqueOrThrow({ where: { id }, select: { eventId: true } });
      await this.audit.record(
        {
          action: 'ticket.restored',
          outcome: 'SUCCESS',
          actor: this.actor(user),
          entityType: 'ticket',
          entityId: id,
          eventId: ticket.eventId,
          request,
        },
        tx,
      );
      return this.loadDetail(tx, id);
    });
  }

  /** Reemite o QR/código de um ingresso PENDING com credencial. O UPDATE condicional trava a linha até o commit. */
  async reissue(id: string, user: AuthUser, request: Request): Promise<TicketDetail> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.ticket.updateMany({
        where: { id, status: 'PENDING', digitalIssuedAt: { not: null } },
        data: { updatedAt: new Date() },
      });
      if (count === 0) {
        await this.stateConflict(
          tx,
          id,
          'Só é possível reemitir o QR de ingressos autorizados, não utilizados e com ingresso digital emitido.',
        );
      }
      await this.tokens.reissue(tx, id);
      const ticket = await tx.ticket.findUniqueOrThrow({
        where: { id },
        select: { eventId: true, tokenVersion: true },
      });
      await this.audit.record(
        {
          action: 'ticket.reissued',
          outcome: 'SUCCESS',
          actor: this.actor(user),
          entityType: 'ticket',
          entityId: id,
          eventId: ticket.eventId,
          metadata: { tokenVersion: ticket.tokenVersion },
          request,
        },
        tx,
      );
      return this.loadDetail(tx, id);
    });
  }
}
