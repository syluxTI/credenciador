import type { TicketDetail, TicketListItem, ValidationListItem } from '@credenciador/shared';
import { displayName, documentMasked, ticketHolderName } from '../../core/customer-view.js';
import type { Prisma } from '../../generated/prisma/client.js';

/** Seleção compartilhada do ingresso para listagem/detalhe (nunca inclui o documento completo na saída). */
export const ticketInclude = {
  category: { select: { name: true } },
  customer: { select: { id: true, name: true, document: true, documentType: true } },
  event: { select: { id: true, name: true } },
  // O nome de quem validou vem da validação aprovada (única por ingresso).
  validations: {
    where: { outcome: 'APPROVED' },
    orderBy: { createdAt: 'asc' },
    select: { eventDay: true, validatedBy: { select: { name: true } } },
  },
} satisfies Prisma.TicketInclude;

export type TicketRow = Prisma.TicketGetPayload<{ include: typeof ticketInclude }>;

export function toTicketListItem(ticket: TicketRow): TicketListItem {
  return {
    id: ticket.id,
    status: ticket.status,
    source: ticket.source,
    category: ticket.category?.name ?? null,
    origin: ticket.origin,
    customer: {
      id: ticket.customer.id,
      name: ticketHolderName(ticket),
      documentMasked: documentMasked(ticket.customer),
      documentType: ticket.customer.documentType,
    },
    externalOrderId: ticket.externalOrderId,
    externalTicketId: ticket.externalTicketId,
    digitalIssuedAt: ticket.digitalIssuedAt?.toISOString() ?? null,
    validatedAt: ticket.validatedAt?.toISOString() ?? null,
    checkinDays: ticket.validations.map((v) => v.eventDay.toISOString().slice(0, 10)),
    validatedByName: ticket.validations[0]?.validatedBy.name ?? null,
    createdAt: ticket.createdAt.toISOString(),
  };
}

/** Tentativa de credenciamento com os dados necessários ao contrato (validations.ts). */
export const validationInclude = {
  ticket: { select: { id: true, category: { select: { name: true } } } },
  validatedBy: { select: { id: true, name: true } },
} satisfies Prisma.TicketValidationInclude;

export type ValidationRow = Prisma.TicketValidationGetPayload<{ include: typeof validationInclude }>;

export function toValidationItem(
  row: ValidationRow,
  customer: { id: string; name: string | null; document: string; documentType: 'CPF' | 'CNPJ' },
): ValidationListItem {
  return {
    id: row.id,
    outcome: row.outcome,
    method: row.method,
    createdAt: row.createdAt.toISOString(),
    eventDay: row.eventDay.toISOString().slice(0, 10),
    entryPoint: row.entryPoint,
    ticket: { id: row.ticket.id, category: row.ticket.category?.name ?? null },
    customer: {
      id: customer.id,
      name: displayName(customer),
      documentMasked: documentMasked(customer),
      documentType: customer.documentType,
    },
    validatedBy: { id: row.validatedBy.id, name: row.validatedBy.name },
  };
}

export function toTicketDetail(ticket: TicketRow, validations: ValidationListItem[]): TicketDetail {
  return {
    ...toTicketListItem(ticket),
    event: ticket.event,
    importId: ticket.importId,
    tokenVersion: ticket.tokenVersion,
    revokedAt: ticket.revokedAt?.toISOString() ?? null,
    revokedReason: ticket.revokedReason,
    updatedAt: ticket.updatedAt.toISOString(),
    validations,
  };
}
