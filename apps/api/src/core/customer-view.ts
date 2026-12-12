import { maskDocument, UNNAMED_CUSTOMER_LABEL } from '@credenciador/shared';

/** Nome de exibição: "Nome não informado" quando a planilha importada não trouxe o nome. */
export function displayName(customer: { name: string | null }): string {
  const name = customer.name?.trim();
  return name ? name : UNNAMED_CUSTOMER_LABEL;
}

export function ticketHolderName(ticket: { holderName: string | null; customer: { name: string | null } }): string {
  const name = ticket.holderName?.trim();
  return name ? name : displayName(ticket.customer);
}

/** Documento mascarado (a API NUNCA devolve o documento completo, salvo ação auditada de revelação). */
export function documentMasked(customer: { document: string }): string {
  return maskDocument(customer.document);
}
