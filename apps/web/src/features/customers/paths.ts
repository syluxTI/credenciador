export const NEW_CUSTOMER_PATH = '/clientes/novo';

export interface NewCustomerPathOptions {
  /** Para onde o botão "voltar" leva. */
  back?: string;
  /** Destino após salvar; aceita os marcadores :customerId e :ticketId. */
  next?: string;
}

/** Monta o endereço do cadastro rápido com a volta e o destino da tela que chamou. */
export function newCustomerPath(options: NewCustomerPathOptions = {}): string {
  const params = new URLSearchParams();
  if (options.back) params.set('voltar', options.back);
  if (options.next) params.set('proximo', options.next);
  const query = params.toString();
  return query ? `${NEW_CUSTOMER_PATH}?${query}` : NEW_CUSTOMER_PATH;
}

/** Só caminhos internos (começam com uma barra e não com duas) servem como destino. */
export function safeInternalPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null;
  return value;
}

export function resolveNextPath(template: string, ids: { customerId: string; ticketId: string }): string {
  return template.replaceAll(':customerId', ids.customerId).replaceAll(':ticketId', ids.ticketId);
}
