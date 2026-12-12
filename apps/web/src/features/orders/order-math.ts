import type { OrderDetail, OrderItemInput, PaymentCondition, Product } from '@credenciador/shared';
import { hourLabel } from './queries';

/** Preço unitário do cardápio para a condição; null se o produto não tem essa condição. */
export function unitPrice(product: Product, condition: PaymentCondition): number | null {
  return condition === 'CASH' ? product.cashPriceCents : product.installmentPriceCents;
}

/** Total EXIBIDO (a API recalcula tudo no servidor; o preço nunca é enviado). */
export function selectionTotal(products: readonly Product[], selection: readonly OrderItemInput[]): number {
  return selection.reduce((sum, item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    return sum + (product ? (unitPrice(product, item.condition) ?? 0) : 0);
  }, 0);
}

export interface Step {
  key: string;
  title: string;
  detail: string;
  done: boolean;
}

/** Linha do tempo do protótipo: Fechado, Formulário, Pago, Contrato. O primeiro passo pendente fica laranja. */
export function buildTimeline(order: OrderDetail): Step[] {
  return [
    {
      key: 'closed',
      title: order.seller ? 'Fechado com tag' : 'Venda registrada',
      detail: hourLabel(order.closedAt) || 'Agora',
      done: order.closedAt !== null,
    },
    {
      key: 'form',
      title: order.formFilledAt ? 'Formulário preenchido' : 'Formulário do cliente',
      detail: order.formFilledAt ? hourLabel(order.formFilledAt) : 'Aguardando o cliente',
      done: order.formFilledAt !== null,
    },
    {
      key: 'paid',
      title: order.balancePlan ? 'Pago (entrada)' : 'Pago',
      detail: order.paidAt
        ? hourLabel(order.paidAt)
        : order.status === 'PAYMENT_REVIEW'
          ? 'Aguardando aprovação do líder'
          : 'Conta na meta e no ranking',
      done: order.paidAt !== null,
    },
    {
      key: 'contract',
      title: 'Contrato assinado',
      detail: order.contractSignedAt ? hourLabel(order.contractSignedAt) : 'Depois do pagamento',
      done: order.contractSignedAt !== null,
    },
  ];
}

