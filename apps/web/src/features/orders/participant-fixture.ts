import type { ParticipantDetail } from '@credenciador/shared';

/** Participante FICTÍCIO para testes de pedido. */
export function participantFixtureFor(customerId: string): ParticipantDetail {
  return {
    customerId,
    ticketId: '22222222-2222-4222-8222-222222222222',
    name: 'Rafael Monteiro',
    documentMasked: '***.456.789-**',
    documentType: 'CPF',
    category: { id: '33333333-3333-4333-8333-333333333333', name: 'VIP', tier: 'VIP' },
    origin: 'SALE',
    dataSource: 'SPREADSHEET',
    activeSince: null,
    checkinDays: [],
    company: 'Monteiro Engenharia',
    jobTitle: null,
    revenueRange: null,
    employeeCount: null,
    companyDocument: '12345678000190',
    email: null,
    phone: '61998123344',
    phoneOriginal: '61998123344',
    phoneChangedAt: null,
    phoneChangedByDisplayName: null,
    negotiation: { state: 'FREE', sellerDisplayName: null, sellerId: null, orderId: null, orderNumber: null },
    orders: [],
  };
}
