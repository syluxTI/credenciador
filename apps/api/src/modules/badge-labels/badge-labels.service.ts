import { Injectable } from '@nestjs/common';
import {
  BADGE_LABEL_BATCH_MAX,
  ticketTierFromCategory,
  type BadgeLabel,
  type BadgeLabelPrintStatus,
  type BatchBadgeLabelsRequest,
  type BatchBadgeLabelsResponse,
  type DoorTicketView,
  type RecordBadgeLabelPrintsRequest,
  type RecordBadgeLabelPrintsResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { TicketTokenService } from '../../core/ticket-token.service.js';
import { ticketHolderName } from '../../core/customer-view.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { doorTicketSelect, toDoorTicket } from '../door/door-query.service.js';
import { EventsService, eventToday } from '../events/events.service.js';
import { documentMasked } from '../../core/customer-view.js';

const AUDIT_TICKET_IDS_MAX = 50;

const ticketSelect = {
  id: true,
  customerId: true,
  status: true,
  tokenNonce: true,
  tokenVersion: true,
  digitalIssuedAt: true,
  holderName: true,
  area: true,
  customer: { select: { name: true } },
  category: { select: { name: true } },
} satisfies Prisma.TicketSelect;
type TicketRow = Prisma.TicketGetPayload<{ select: typeof ticketSelect }>;

interface PrintAgg {
  printCount: number;
  lastPrintedAt: Date;
}

/** Etiqueta do crachá: dados para imprimir, registro das impressões e lote (contrato em shared/badge-labels). */
@Injectable()
export class BadgeLabelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
    private readonly tokens: TicketTokenService,
  ) {}

  async get(ticketId: string): Promise<BadgeLabel> {
    const event = await this.events.resolve();
    const ticket = await this.prisma.ticket.findFirst({ where: { id: ticketId, eventId: event.id }, select: ticketSelect });
    if (!ticket) throw new AppException('NOT_FOUND', 404, 'Ingresso não encontrado.');
    if (ticket.status === 'REVOKED') {
      throw new AppException('TICKET_INVALID_STATE', 409, 'Ingresso revogado: não é possível imprimir a etiqueta.');
    }
    const [label] = await this.toLabels([ticket]);
    return label as BadgeLabel;
  }

  /** Tela do ingresso do credenciador: titular mascarado, ingresso como na busca da porta e etiqueta (null se REVOKED). */
  async view(ticketId: string, user: AuthUser): Promise<DoorTicketView> {
    const event = await this.events.resolve();
    const today = new Date(`${eventToday(event).date}T00:00:00.000Z`);
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId, eventId: event.id },
      select: {
        ...ticketSelect,
        ...doorTicketSelect(today),
        customer: { select: { id: true, name: true, document: true, documentType: true, company: true } },
      },
    });
    if (!ticket) throw new AppException('NOT_FOUND', 404, 'Ingresso não encontrado.');
    const [label] = ticket.status === 'REVOKED' ? [null] : await this.toLabels([ticket]);
    return {
      customer: {
        id: ticket.customer.id,
        name: ticketHolderName(ticket),
        documentMasked: documentMasked(ticket.customer),
        documentType: ticket.customer.documentType,
        company: ticket.customer.company,
      },
      ticket: toDoorTicket(ticket, user),
      label: label ?? null,
    };
  }

  async batch(body: BatchBadgeLabelsRequest, user: AuthUser, request: Request): Promise<BatchBadgeLabelsResponse> {
    const event = await this.events.resolve();
    const where: Prisma.TicketWhereInput = { eventId: event.id, status: { not: 'REVOKED' } };
    if (body.ticketIds) where.id = { in: body.ticketIds };
    if (body.categoryId) where.categoryId = body.categoryId;
    if (body.onlyNotPrinted) where.labelPrints = { none: {} };
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        select: ticketSelect,
        orderBy: [{ customer: { nameSearch: 'asc' } }, { id: 'asc' }],
        take: BADGE_LABEL_BATCH_MAX,
      }),
    ]);
    const items = await this.toLabels(rows);
    // O lote entrega credenciais (QR) de até BADGE_LABEL_BATCH_MAX ingressos: fica auditado (sem o conteúdo do QR).
    await this.audit.record({
      action: 'checkin.label_batch_generated',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.name },
      entityType: 'badge_label_print',
      eventId: event.id,
      metadata: {
        categoryId: body.categoryId ?? null,
        ticketIdsRequested: body.ticketIds?.length ?? 0,
        onlyNotPrinted: body.onlyNotPrinted ?? false,
        count: items.length,
        total,
      },
      request,
    });
    return { items, total };
  }

  async record(
    body: RecordBadgeLabelPrintsRequest,
    user: Pick<AuthUser, 'id' | 'roles' | 'name'>,
    request: Request,
    extraAudit: Record<string, string | number | boolean | null> = {},
  ): Promise<RecordBadgeLabelPrintsResponse> {
    if (body.kind === 'BATCH' && !user.roles.includes('ADMIN')) {
      throw new AppException('FORBIDDEN', 403, 'Você não tem permissão para acessar este recurso.');
    }
    const event = await this.events.resolve();
    const ticketIds = [...new Set(body.ticketIds)];
    const found = await this.prisma.ticket.findMany({
      where: { id: { in: ticketIds }, eventId: event.id },
      select: { id: true },
    });
    if (found.length !== ticketIds.length) throw new AppException('NOT_FOUND', 404, 'Ingresso não encontrado.');

    let validationByTicket = new Map<string, string>();
    if (body.validationId) {
      const validation = await this.prisma.ticketValidation.findUnique({
        where: { id: body.validationId },
        select: { id: true, ticketId: true },
      });
      if (!validation || ticketIds.length !== 1 || validation.ticketId !== ticketIds[0]) {
        throw new AppException('VALIDATION_ERROR', 422, 'O check-in informado não é deste ingresso.', {
          details: [{ path: 'validationId', message: 'O check-in informado não é deste ingresso' }],
        });
      }
      validationByTicket.set(validation.ticketId, validation.id);
    } else if (body.kind === 'CHECKIN') {
      validationByTicket = await this.todayApprovals(event, ticketIds);
    }

    const replayed = await this.prisma.$transaction(async (tx) => {
      // Serializa reenvios simultâneos do mesmo (quem, clientRequestId): não há índice único (um lote divide o id).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`badge-label-print:${user.id}:${body.clientRequestId}`}))`;
      const existing = await tx.badgeLabelPrint.count({
        where: { printedById: user.id, clientRequestId: body.clientRequestId },
      });
      if (existing > 0) return existing;
      await tx.badgeLabelPrint.createMany({
        data: ticketIds.map((ticketId) => ({
          ticketId,
          eventId: event.id,
          validationId: validationByTicket.get(ticketId) ?? null,
          kind: body.kind,
          printedById: user.id,
          clientRequestId: body.clientRequestId,
        })),
      });
      await this.audit.record(
        {
          action: 'checkin.label_printed',
          outcome: 'SUCCESS',
          actor: { userId: user.id, roles: user.roles, label: user.name },
          entityType: ticketIds.length === 1 ? 'ticket' : 'badge_label_print',
          entityId: ticketIds.length === 1 ? ticketIds[0] : undefined,
          eventId: event.id,
          metadata: {
            kind: body.kind,
            count: ticketIds.length,
            ticketIds: ticketIds.slice(0, AUDIT_TICKET_IDS_MAX),
            ...extraAudit,
          },
          request,
        },
        tx,
      );
      return 0;
    });

    const ids =
      replayed > 0
        ? (
            await this.prisma.badgeLabelPrint.findMany({
              where: { printedById: user.id, clientRequestId: body.clientRequestId },
              select: { ticketId: true },
            })
          ).map((row) => row.ticketId)
        : ticketIds;
    const aggregates = await this.aggregates(ids);
    const items: BadgeLabelPrintStatus[] = ids.flatMap((ticketId) => {
      const agg = aggregates.get(ticketId);
      return agg ? [{ ticketId, printCount: agg.printCount, lastPrintedAt: agg.lastPrintedAt.toISOString() }] : [];
    });
    return replayed > 0
      ? { recorded: replayed, replayed: true, items }
      : { recorded: ticketIds.length, replayed: false, items };
  }

  /** Check-in APROVADO de hoje de cada ingresso (o mais recente), quando existir. */
  private async todayApprovals(
    event: Awaited<ReturnType<EventsService['resolve']>>,
    ticketIds: string[],
  ): Promise<Map<string, string>> {
    const eventDay = new Date(`${eventToday(event).date}T00:00:00.000Z`);
    const rows = await this.prisma.ticketValidation.findMany({
      where: { ticketId: { in: ticketIds }, eventId: event.id, eventDay, outcome: 'APPROVED' },
      select: { id: true, ticketId: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return new Map(rows.map((row) => [row.ticketId, row.id]));
  }

  private async aggregates(ticketIds: string[]): Promise<Map<string, PrintAgg>> {
    const rows = await this.prisma.badgeLabelPrint.groupBy({
      by: ['ticketId'],
      where: { ticketId: { in: ticketIds } },
      _count: { _all: true },
      _max: { printedAt: true },
    });
    return new Map(
      rows.flatMap((row) =>
        row._max.printedAt ? [[row.ticketId, { printCount: row._count._all, lastPrintedAt: row._max.printedAt }] as const] : [],
      ),
    );
  }

  /** Emite as credenciais que faltarem (uma transação) e monta as etiquetas. */
  private async toLabels(rows: TicketRow[]): Promise<BadgeLabel[]> {
    let tickets = rows;
    const missing = rows.filter((row) => !row.tokenNonce || !row.digitalIssuedAt).map((row) => row.id);
    if (missing.length > 0) {
      // Um lote pode trazer até BADGE_LABEL_BATCH_MAX ingressos sem credencial: prazo maior que o padrão (5 s).
      await this.prisma.$transaction(
        async (tx) => {
          for (const id of missing) await this.tokens.issue(tx, id);
        },
        { maxWait: 10_000, timeout: 60_000 },
      );
      const fresh = new Map(
        (
          await this.prisma.ticket.findMany({
            where: { id: { in: missing } },
            select: { id: true, tokenNonce: true, tokenVersion: true, digitalIssuedAt: true },
          })
        ).map((row) => [row.id, row]),
      );
      tickets = rows.map((row) => ({ ...row, ...(fresh.get(row.id) ?? {}) }));
    }
    const aggregates = await this.aggregates(tickets.map((row) => row.id));
    return tickets.map((ticket) => {
      const presentation = this.tokens.present(ticket);
      if (!presentation) throw new AppException('INTERNAL_ERROR', 500, 'Não foi possível emitir a credencial do ingresso.');
      const agg = aggregates.get(ticket.id);
      const category = ticket.category?.name ?? null;
      return {
        ticketId: ticket.id,
        customerId: ticket.customerId,
        name: ticketHolderName(ticket),
        tier: ticketTierFromCategory(category),
        category,
        area: ticket.area,
        qrPayload: presentation.qrPayload,
        printCount: agg?.printCount ?? 0,
        lastPrintedAt: agg ? agg.lastPrintedAt.toISOString() : null,
      };
    });
  }
}
