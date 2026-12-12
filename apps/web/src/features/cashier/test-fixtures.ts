import type { ApprovalItem, OrderDetail, OrderListItem, PaymentListItem } from '@credenciador/shared';

// Valores FICTÍCIOS (o repositório é público).
export const ORDER_ID = '33333333-3333-4333-8333-333333333301';
export const PRODUCT_ID = '44444444-4444-4444-8444-444444444401';
const PERSON = { id: '22222222-2222-4222-8222-222222222231', displayName: 'Pedro L.' };

export function orderListItem(overrides: Partial<OrderListItem> = {}): OrderListItem {
  return {
    id: ORDER_ID,
    number: 4807,
    status: 'FORM_FILLED',
    channel: 'SELLER',
    customer: {
      id: '55555555-5555-4555-8555-555555555501',
      name: 'Juliana Prado',
      firstName: 'Juliana',
      company: null,
      category: null,
      tier: null,
      phone: null,
    },
    seller: PERSON,
    itemsLabel: 'Vanguard à vista',
    products: [{ id: PRODUCT_ID, name: 'Vanguard', logoKey: 'vanguard', logoUrl: null, logoLightUrl: null }],
    totalCents: 100_000,
    paidCents: 0,
    createdAt: '2026-12-05T13:00:00.000Z',
    closedAt: '2026-12-05T13:05:00.000Z',
    formFilledAt: '2026-12-05T13:10:00.000Z',
    paidAt: null,
    includesPartner: false,
    includesSecondSeat: false,
    ...overrides,
  };
}

export function orderDetail(overrides: Partial<OrderDetail> = {}): OrderDetail {
  return {
    ...orderListItem(),
    eventId: '11111111-1111-4111-8111-111111111111',
    ticketId: null,
    createdBy: PERSON,
    items: [
      {
        id: '66666666-6666-4666-8666-666666666601',
        product: { id: PRODUCT_ID, name: 'Vanguard', logoKey: 'vanguard', logoUrl: null, logoLightUrl: null },
        condition: 'CASH',
        unitPriceCents: 100_000,
        negotiated: false,
      },
    ],
    subtotalCents: 100_000,
    partnerSurchargeCents: 0,
    secondSeatSurchargeCents: 0,
    secondSeatAvailable: false,
    partner: null,
    discountBps: 0,
    discountApprovedBy: null,
    refundedCents: 0,
    balanceCents: 100_000,
    contractSignedAt: null,
    canceledAt: null,
    cancelReason: null,
    formUrl: null,
    formExpiresAt: null,
    formPending: true,
    payments: [],
    discountRequests: [],
    cancellationRequests: [],
    paymentApproval: null,
    balancePlan: null,
    permissions: {
      canEditItems: false,
      canRequestDiscount: false,
      canClose: false,
      canDiscard: false,
      canRegisterPayment: true,
      canRequestCancellation: true,
      canChangeSeller: false,
      canMarkContractSigned: false,
      canEditPartner: false,
      canEditSecondSeat: false,
      canEditPrices: false,
      canRenewFormLink: false,
      canCancelDirectly: false,
      canConfirmDownPayment: false,
      canDecidePayment: false,
    },
    ...overrides,
  };
}

export function paymentListItem(overrides: Partial<PaymentListItem> = {}): PaymentListItem {
  return {
    id: '77777777-7777-4777-8777-777777777701',
    orderId: ORDER_ID,
    method: 'PIX',
    amountCents: 100_000,
    installments: 1,
    acquirer: null,
    transactionId: 'E2E-TESTE-1',
    payerName: null,
    payerDocumentMasked: null,
    receiptUrl: '/api/v1/files/88888888-8888-4888-8888-888888888801',
    receiptMimeType: 'image/jpeg',
    registeredBy: { id: '22222222-2222-4222-8222-222222222225', displayName: 'Cris C.' },
    duplicateConfirmed: false,
    reconciliation: 'REGISTERED',
    reconciledBy: null,
    reconciledAt: null,
    reconciliationNote: null,
    rejectedAt: null,
    createdAt: '2026-12-05T14:00:00.000Z',
    order: {
      id: ORDER_ID,
      number: 4807,
      status: 'PAID',
      customerName: 'Juliana Prado',
      sellerDisplayName: 'Pedro L.',
      totalCents: 100_000,
    },
    ...overrides,
  };
}

const CONTEXT = {
  id: ORDER_ID,
  number: 4807,
  customerName: 'Juliana Prado',
  itemsLabel: 'Vanguard à vista',
  sellerDisplayName: 'Pedro L.',
  totalCents: 100_000,
};

export function discountApproval(overrides: Partial<Extract<ApprovalItem, { kind: 'DISCOUNT' }>['request']> = {}): ApprovalItem {
  return {
    kind: 'DISCOUNT',
    order: CONTEXT,
    request: {
      id: '99999999-9999-4999-8999-999999999901',
      orderId: ORDER_ID,
      orderNumber: 4807,
      percentBps: 500,
      reason: 'Cliente fechou duas vagas',
      status: 'PENDING',
      fromCents: 100_000,
      toCents: 95_000,
      requestedBy: PERSON,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      createdAt: '2026-12-05T13:30:00.000Z',
      ...overrides,
    },
  };
}

export function cancellationApproval(): ApprovalItem {
  return {
    kind: 'CANCELLATION',
    order: { ...CONTEXT, number: 4790, itemsLabel: 'Vanguard parcelado' },
    request: {
      id: '99999999-9999-4999-8999-999999999902',
      orderId: ORDER_ID,
      orderNumber: 4790,
      kind: 'TOTAL',
      reason: 'Cliente desistiu antes do pagamento.',
      refundCents: null,
      status: 'PENDING',
      requestedBy: { id: '22222222-2222-4222-8222-222222222232', displayName: 'Diego S.' },
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      refundReceiptUrl: null,
      createdAt: '2026-12-05T13:40:00.000Z',
    },
  };
}

export function paymentApprovalItem(
  overrides: Partial<Extract<ApprovalItem, { kind: 'PAYMENT' }>['request']> = {},
): ApprovalItem {
  const { order: _order, ...payment } = paymentListItem();
  return {
    kind: 'PAYMENT',
    order: CONTEXT,
    request: {
      id: '99999999-9999-4999-8999-999999999931',
      orderId: ORDER_ID,
      orderNumber: 4807,
      status: 'PENDING',
      amountCents: 100_000,
      payments: [payment],
      requestedBy: PERSON,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      downPayment: null,
      createdAt: '2026-12-05T14:00:00.000Z',
      ...overrides,
    },
  };
}
