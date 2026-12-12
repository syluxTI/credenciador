import { UNNAMED_CUSTOMER_LABEL, type Negotiation } from '@credenciador/shared';
import type { StatusPillTone } from '@/design-system';
import { DEFAULT_TIMEZONE } from '@/lib/format';

/** "14h03" (hora do check-in no fuso do evento). */
export function activeLabel(value: string, timeZone = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(
    new Date(value),
  );
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('hour')}h${get('minute')}`;
}

export function initialsOf(name: string): string {
  if (name === UNNAMED_CUSTOMER_LABEL) return '?';
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '?';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

/** Texto e tom do selo de negociação (doc 06): Livre verde · Fechado laranja · Pago ouro. */
export function negotiationPill(negotiation: Negotiation): { tone: StatusPillTone; label: string } {
  const seller = negotiation.sellerDisplayName;
  switch (negotiation.state) {
    case 'FREE':
      return { tone: 'ok', label: 'Livre para negociar' };
    case 'OPEN':
      return { tone: 'neutral', label: seller ? `Em negociação com ${seller}` : 'Em negociação' };
    case 'CLOSED':
      return { tone: 'wait', label: seller ? `Fechado com ${seller}` : 'Fechado no caixa' };
    case 'PAID':
      return { tone: 'cash', label: seller ? `Pago · ${seller}` : 'Pago no caixa' };
  }
}

/** Frase do aviso da ficha. */
export function negotiationSentence(negotiation: Negotiation): { strong: string; rest: string } {
  const seller = negotiation.sellerDisplayName;
  switch (negotiation.state) {
    case 'FREE':
      return { strong: 'Livre para negociar.', rest: 'Nenhum vendedor com pedido.' };
    case 'OPEN':
      return { strong: 'Em negociação.', rest: seller ? `${seller} está montando o pedido.` : 'Há um pedido aberto.' };
    case 'CLOSED':
      return { strong: seller ? `Fechado com ${seller}.` : 'Fechado no caixa.', rest: 'Aguardando pagamento.' };
    case 'PAID':
      return { strong: seller ? `Pago · ${seller}.` : 'Pago no caixa.', rest: 'Venda concluída.' };
  }
}
