import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { eventFixture } from '@/test/fixtures';
import { orderListItem } from '@/features/cashier/test-fixtures';
import { renderApp } from '@/test/render';
import { API, server } from '@/test/server';

const user = userEvent.setup();
const ID = (n: number) => `33333333-3333-4333-8333-33333333333${n}`;
const NOW = '2026-11-20T15:00:00.000Z';

const goal = {
  eventId: ID(0),
  windowStart: '2026-11-20',
  windowEnd: '2026-11-21',
  paidCents: 284_000_000,
  paidOrders: 10,
  paidItems: 61,
  targetCents: 500_000_000,
  milestones: [
    { id: ID(1), amountCents: 300_000_000, prize: 'Prêmio A', sortOrder: 0, reachedAt: null, segmentIndex: 17 },
    { id: ID(2), amountCents: 500_000_000, prize: 'Prêmio B', sortOrder: 1, reachedAt: null, segmentIndex: 39 },
  ],
  nextMilestone: { id: ID(1), amountCents: 300_000_000, prize: 'Prêmio A', remainingCents: 16_000_000 },
  referenceProduct: null,
  remainingInReferenceUnits: null,
  pace: { lastHourCents: 0, perHourCents: 0 },
  projectionCents: null,
  lastSale: null,
  updatedAt: NOW,
};

const overview = (over: Record<string, unknown> = {}) => ({
  period: 'DAY1',
  range: { from: '2026-11-20', to: '2026-11-20' },
  checkins: { present: 1284, expected: 3000 },
  sales: { paidCents: 284_000_000, paidItems: 61, awaitingPaymentCount: 11, awaitingPaymentCents: 49_200_000, directPaidCents: 31_000_000 },
  goal,
  arrivalsByHour: [{ hour: 8, count: 10 }, { hour: 9, count: 40 }, { hour: 10, count: 25 }],
  peakHour: 9,
  qrShare: 0.94,
  manualShare: 0.06,
  ranking: [{ position: 1, userId: ID(5), displayName: 'Lucas T.', photoUrl: null, paidCents: 27_000_000, itemCount: 6, orderCount: 3, isMe: false }],
  generatedAt: NOW,
  ...over,
});

const sales = {
  period: 'DAY1',
  range: { from: '2026-11-20', to: '2026-11-20' },
  scopeLabel: 'Time Lia L.',
  totals: { soldCents: 20_000_00, paidCents: 10_000_00, orders: 2, items: 2, averageTicketCents: 10_000_00 },
  bySellerVsDirect: { sellerPaidCents: 10_000_00, directPaidCents: 0 },
  byProduct: [{ product: { id: ID(6), name: 'Produto Teste', logoKey: null, logoUrl: null, logoLightUrl: null }, items: 2, soldCents: 20_000_00, paidCents: 10_000_00 }],
  funnel: { open: 1, closed: 1, formFilled: 0, paid: 1, contractSigned: 0, canceled: 0 },
  conversionByCategory: [],
  ranking: [],
  generatedAt: NOW,
};

describe('Painel', () => {
  it('visão geral: indicadores, meta, chegada e ranking; troca de aba pede o período certo', async () => {
    const periods: (string | null)[] = [];
    server.use(
      http.get(`*${API}/events/current`, () => HttpResponse.json({ ...eventFixture, days: ['2026-11-20', '2026-11-21'], today: { date: '2026-11-20', dayIndex: 0, isLive: true } })),
      http.get(`*${API}/reports/overview`, ({ request }) => {
        const period = new URL(request.url).searchParams.get('period');
        periods.push(period);
        return HttpResponse.json(overview({ period, checkins: { present: period === 'ALL' ? 2000 : 1284, expected: 3000 } }));
      }),
    );
    renderApp({ route: '/painel', session: 'ADMIN' });
    expect(await screen.findByRole('heading', { name: 'Visão geral' })).toBeInTheDocument();
    expect(await screen.findByText('1.284')).toBeInTheDocument();
    expect(screen.getByText('de 3.000 esperados')).toBeInTheDocument();
    expect(screen.getByText('R$ 2,84 mi')).toBeInTheDocument();
    expect(screen.getByText('11')).toBeInTheDocument();
    expect(screen.getByText('vendas sem tag')).toBeInTheDocument();
    expect(screen.getByText('Faltam R$ 160 mil para Prêmio A')).toBeInTheDocument();
    expect(screen.getByText('Lucas T.')).toBeInTheDocument();
    expect(screen.getByText(/Pico entre 9h e 10h\. QR 94%, manual 6%/)).toBeInTheDocument();
    expect(periods[0]).toBe('DAY1');
    await user.click(screen.getByRole('tab', { name: 'Consolidado' }));
    expect(await screen.findByText('2.000')).toBeInTheDocument();
    expect(periods).toContain('ALL');
  });

  it('visão geral: erro tem nova tentativa e a exportação baixa o CSV do período', async () => {
    let calls = 0;
    server.use(
      http.get(`*${API}/reports/overview`, () => {
        calls += 1;
        return calls === 1 ? HttpResponse.json({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Falhou' }, { status: 500 }) : HttpResponse.json(overview());
      }),
    );
    const clicked: string[] = [];
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute('href') ?? '');
    });
    renderApp({ route: '/painel?periodo=ALL', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: /tentar novamente/i }));
    await screen.findByText('1.284');
    await user.click(screen.getByRole('button', { name: /exportar/i }));
    await user.click(await screen.findByRole('menuitem', { name: /vendas por vendedor/i }));
    expect(clicked).toEqual(['/api/v1/reports/export/sales-by-seller?period=ALL']);
    spy.mockRestore();
  });

  it('vendas do líder: mostra o escopo do time e não oferece exportação', async () => {
    server.use(http.get(`*${API}/reports/sales`, () => HttpResponse.json(sales)));
    renderApp({ route: '/painel/vendas?periodo=DAY1', session: 'LEADER' });
    expect(await screen.findByText('Time Lia L.')).toBeInTheDocument();
    expect(screen.getByText('Produto Teste')).toBeInTheDocument();
    expect(screen.getByText('Fechados (aguardando)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /exportar/i })).not.toBeInTheDocument();
  });

  it('vendas: o olho mostra e oculta o CPF e o CNPJ do cliente no pedido', async () => {
    const order = orderListItem();
    let reveals = 0;
    server.use(
      http.get(`*${API}/reports/sales`, () => HttpResponse.json(sales)),
      http.get(`*${API}/users`, () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0, totalPages: 0, counts: { active: 0, invited: 0, blocked: 0, deactivated: 0 } }),
      ),
      http.get(`*${API}/orders`, () =>
        HttpResponse.json({
          items: [order],
          page: 1,
          pageSize: 20,
          total: 1,
          totalPages: 1,
          queueCount: 0,
          queueCents: 0,
          productTotals: [],
          totalCents: order.totalCents,
        }),
      ),
      http.get(`*${API}/participants/${order.customer.id}`, () =>
        HttpResponse.json({
          customerId: order.customer.id,
          ticketId: null,
          name: order.customer.name,
          documentMasked: '***.456.789-**',
          documentType: 'CPF',
          category: null,
          origin: null,
          dataSource: 'SPREADSHEET',
          activeSince: null,
          checkinDays: [],
          company: 'Prado Consultoria',
          jobTitle: null,
          revenueRange: null,
          employeeCount: null,
          companyDocument: '12345678000190',
          email: null,
          phone: null,
          phoneOriginal: null,
          phoneChangedAt: null,
          phoneChangedByDisplayName: null,
          negotiation: { state: 'FREE', sellerDisplayName: null, sellerId: null, orderId: null, orderNumber: null },
          orders: [],
        }),
      ),
      http.post(`*${API}/participants/${order.customer.id}/reveal-document`, () => {
        reveals += 1;
        return HttpResponse.json({ document: '123.456.789-09', documentType: 'CPF' });
      }),
    );
    renderApp({ route: '/painel/vendas?periodo=DAY1', session: 'ADMIN' });
    expect(await screen.findByText(order.customer.name)).toBeInTheDocument();
    expect(reveals).toBe(0);
    await user.click(screen.getByRole('button', { name: `Mostrar CPF e CNPJ de ${order.customer.name}` }));
    expect(await screen.findByTestId('customer-documents')).toHaveTextContent(
      'CPF 123.456.789-09 · CNPJ 12.345.678/0001-90',
    );
    expect(reveals).toBe(1);
    await user.click(screen.getByRole('button', { name: `Ocultar CPF e CNPJ de ${order.customer.name}` }));
    expect(screen.queryByTestId('customer-documents')).not.toBeInTheDocument();
  });

  it('visão geral: o ícone de calendário abre o cronograma em folha lateral', async () => {
    server.use(
      http.get(`*${API}/reports/overview`, () => HttpResponse.json(overview())),
      http.get(`*${API}/schedule`, () =>
        HttpResponse.json({
          eventName: 'Evento Teste',
          info: { venue: null, capacity: null, cashierLocation: null, ticketTypes: [] },
          days: [
            {
              date: '2026-11-20',
              label: 'Dia 1',
              weekdayLabel: 'sexta, 20/11',
              isToday: true,
              items: [
                {
                  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccc08',
                  day: '2026-11-20',
                  startTime: '09:00',
                  endTime: null,
                  title: 'Abertura do credenciamento',
                  speaker: null,
                  location: 'Balcão A',
                  isHighlight: false,
                  sortOrder: 0,
                  isNow: true,
                  updatedAt: NOW,
                },
              ],
            },
          ],
        }),
      ),
    );
    renderApp({ route: '/painel', session: 'ADMIN' });
    await screen.findByText('1.284');
    await user.click(screen.getByRole('button', { name: 'Ver o cronograma' }));
    const folha = await screen.findByRole('dialog');
    expect(await within(folha).findByText('Abertura do credenciamento')).toBeInTheDocument();
    expect(within(folha).getByText('Balcão A')).toBeInTheDocument();
    expect(within(folha).getByRole('link', { name: 'Editar o cronograma' })).toHaveAttribute(
      'href',
      '/painel/cronograma',
    );
    await user.click(within(folha).getByRole('button', { name: 'Fechar o cronograma' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('líder não abre a visão geral (só o admin)', async () => {
    renderApp({ route: '/painel', session: 'LEADER' });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Visão geral' })).not.toBeInTheDocument());
  });

  it('credenciamento: no-show e ocorrências', async () => {
    server.use(
      http.get(`*${API}/reports/checkins`, () =>
        HttpResponse.json({
          period: 'ALL',
          range: { from: null, to: null },
          present: 2,
          expected: 3,
          arrivalsByHour: [{ hour: 9, count: 2 }],
          peakHour: 9,
          byCredentialer: [{ userId: ID(7), displayName: 'Carla S.', count: 2 }],
          byEntryPoint: [{ entryPoint: null, count: 2 }],
          byMethod: [{ method: 'MANUAL_SEARCH', count: 2 }],
          incidents: [{ kind: 'INVALID_QR', count: 1 }],
          noShow: [{ category: 'Ingresso VIP', tier: 'VIP', origin: 'SALE', expected: 3, present: 2, absent: 1 }],
          retention: { day1: 1, day2: 2, both: 1 },
          generatedAt: NOW,
        }),
      ),
    );
    renderApp({ route: '/painel/credenciamento?periodo=ALL', session: 'ADMIN' });
    expect(await screen.findByText('Carla S.')).toBeInTheDocument();
    const noShow = screen.getByText('Ingresso VIP').closest('li') as HTMLElement;
    expect(within(noShow).getByText('1 de 3')).toBeInTheDocument();
    expect(screen.getByText('Sem ponto informado')).toBeInTheDocument();
  });
});
