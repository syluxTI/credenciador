import type { Prisma } from '../../generated/prisma/client.js';
import type { ExistingTicket } from './import-rules.js';

export const ticketLookupSelect = {
  id: true,
  status: true,
  customerId: true,
  categoryId: true,
  externalOrderId: true,
  externalTicketId: true,
  externalQrId: true,
  holderName: true,
  holderEmail: true,
  revokedById: true,
  revokedImportId: true,
  customer: { select: { document: true } },
} satisfies Prisma.TicketSelect;

export type TicketLookupRow = Prisma.TicketGetPayload<{ select: typeof ticketLookupSelect }>;

export function toExistingTicket(ticket: TicketLookupRow): ExistingTicket {
  return {
    id: ticket.id,
    status: ticket.status,
    customerId: ticket.customerId,
    customerDocument: ticket.customer.document,
    hasCategory: ticket.categoryId !== null,
    externalOrderId: ticket.externalOrderId,
    externalTicketId: ticket.externalTicketId,
    externalQrId: ticket.externalQrId,
    holderName: ticket.holderName,
    holderEmail: ticket.holderEmail,
    revokedById: ticket.revokedById,
    revokedImportId: ticket.revokedImportId,
  };
}

/**
 * Casamento da linha com um ingresso existente do evento (docs/04 §8.2), único para análise e processamento.
 * 1) Com código: o ingresso com esse código; se não existir, ADOTA o ingresso do cliente sem código cujo pedido seja igual
 *    ou em que um dos lados não tenha pedido (o código é gravado depois, em ticketFill).
 * 2) Sem código e com pedido: qualquer ingresso do cliente com esse pedido.
 * 3) Sem código e sem pedido: qualquer ingresso do cliente no evento.
 */
export function matchTicket(
  data: { externalTicketId: string | null; orderId: string | null },
  byCode: TicketLookupRow | null | undefined,
  customerTickets: readonly TicketLookupRow[],
): TicketLookupRow | null {
  if (data.externalTicketId) {
    if (byCode) return byCode;
    const adoptable = customerTickets.filter(
      (t) => t.externalTicketId === null && (t.externalOrderId === data.orderId || t.externalOrderId === null || data.orderId === null),
    );
    return adoptable.find((t) => t.externalOrderId === data.orderId) ?? adoptable[0] ?? null;
  }
  if (data.orderId) return customerTickets.find((t) => t.externalOrderId === data.orderId) ?? null;
  return customerTickets[0] ?? null;
}
