import {
  orderFormLookupResponseSchema,
  orderFormPrefillSchema,
  orderFormSubmitResponseSchema,
  type OrderFormPrefill,
} from '@credenciador/shared';
import { apiFetch } from '@/lib/api';

/** Token do link `/formulario#<token>`: vive no fragmento, nunca vai para a URL da API, para log ou para storage. */
export function readFormToken(hash: string): string | null {
  const token = hash.replace(/^#/, '').trim();
  return token.length > 0 ? token : null;
}

export function inspectOrderForm(token: string, signal?: AbortSignal): Promise<OrderFormPrefill> {
  return apiFetch('/public/order-form/inspect', {
    method: 'POST',
    body: { token },
    schema: orderFormPrefillSchema,
    signal,
    onUnauthorized: 'throw',
  });
}

export function submitOrderForm(token: string, answers: unknown) {
  return apiFetch('/public/order-form/submit', {
    method: 'POST',
    body: { token, answers },
    schema: orderFormSubmitResponseSchema,
    onUnauthorized: 'throw',
  });
}

export type LookupKind = 'CEP' | 'CNPJ';

/** Consulta de CEP/CNPJ feita pela API (a página não chama serviços de fora). */
export function lookupOrderForm(token: string, kind: LookupKind, value: string, signal?: AbortSignal) {
  return apiFetch('/public/order-form/lookup', {
    method: 'POST',
    body: { token, kind, value },
    schema: orderFormLookupResponseSchema,
    signal,
    onUnauthorized: 'throw',
  });
}
