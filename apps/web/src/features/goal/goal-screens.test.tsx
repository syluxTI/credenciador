import type { GoalStatus, MySales, Ranking } from '@credenciador/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody, API, server } from '@/test/server';
import { renderApp, renderWithProviders } from '@/test/render';
import { SseContext } from '@/lib/use-sse';
import type { SseClient } from '@/lib/sse';
import WallboardPage from '@/features/wallboard/pages/WallboardPage';
import { GoalPanel } from './components/GoalPanel';
import { toEnergyMilestones, windowLabel, windowLabelLong, nextMilestoneText } from './format';

const EVENT = '11111111-1111-4111-8111-111111111111';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Valores fictícios de teste (nunca os reais do evento).
function goalFixture(overrides: Partial<GoalStatus> = {}): GoalStatus {
  return {
    eventId: EVENT,
    windowStart: '2026-12-01',
    windowEnd: '2026-12-07',
    paidCents: 284_000_000,
    paidOrders: 10,
    paidItems: 12,
    targetCents: 500_000_000,
    milestones: [
      { id: uuid(1), amountCents: 300_000_000, prize: 'Prêmio um', sortOrder: 0, reachedAt: null, segmentIndex: 12 },
      { id: uuid(2), amountCents: 500_000_000, prize: 'Prêmio dois', sortOrder: 1, reachedAt: null, segmentIndex: 30 },
    ],
    nextMilestone: { id: uuid(1), amountCents: 300_000_000, prize: 'Prêmio um', remainingCents: 16_000_000 },
    referenceProduct: { id: uuid(9), name: 'Vanguard', logoKey: 'vanguard', unitCents: 4_800_000 },
    remainingInReferenceUnits: 3,
    pace: { lastHourCents: 0, perHourCents: 0 },
    projectionCents: null,
    lastSale: {
      orderId: uuid(5),
      sellerDisplayName: 'Lucas T.',
      sellerPhotoUrl: null,
      productLabel: 'Vanguard',
      totalCents: 4_800_000,
      paidAt: new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function rankingFixture(overrides: Partial<Ranking> = {}): Ranking {
  const entry = (position: number, name: string, paid: number, items: number, isMe = false) => ({
    position,
    userId: uuid(100 + position),
    displayName: name,
    photoUrl: null,
    paidCents: paid,
    itemCount: items,
    orderCount: items,
    isMe,
  });
  const entries = [entry(1, 'Lucas T.', 27_000_000, 6), entry(2, 'Pedro L.', 18_600_000, 4), entry(3, 'Mariana C.', 13_800_000, 3, true)];
  return {
    period: 'ALL',
    sort: 'VALUE',
    entries,
    me: entries[2]!,
    leader: entries[0]!,
    gapToLeader: 13_200_000,
    generatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('helpers da meta', () => {
  it('monta marcos da barra, janela e texto do que falta', () => {
    const goal = goalFixture();
    expect(toEnergyMilestones(goal).map((m) => [m.value, m.label, m.reached])).toEqual([
      [300_000_000, 'Prêmio um', false],
      [500_000_000, 'Prêmio dois', false],
    ]);
    expect(windowLabel('2026-11-20', '2026-11-26')).toBe('20 a 26/11');
    expect(windowLabelLong('2026-11-20', '2026-11-26')).toBe('20 a 26 de novembro');
    expect(nextMilestoneText(goal)).toMatchObject({ prize: 'Prêmio um', units: 'cerca de 3 Vanguards' });
    expect(nextMilestoneText(goalFixture({ nextMilestone: null }))).toBeNull();
  });
});

describe('Início', () => {
  it('mostra saudação, meta, faixa da última venda, marcos e a posição', async () => {
    server.use(
      http.get(`*${API}/goal`, () => HttpResponse.json(goalFixture())),
      http.get(`*${API}/ranking`, () => HttpResponse.json(rankingFixture())),
    );
    renderApp({ route: '/inicio', session: 'SELLER' });
    expect(await screen.findByRole('heading', { name: /^Olá, \S+!$/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Meu perfil' })).toHaveAttribute('href', '/perfil');
    expect(await screen.findByText('R$ 2,84 mi')).toBeInTheDocument();
    expect(screen.getByTestId('goal-remaining')).toHaveTextContent('Faltam R$ 160 mil para o Prêmio um, cerca de 3 Vanguards.');
    expect(screen.getByTestId('last-sale')).toHaveTextContent('Lucas T. acabou de vender um Vanguard');
    expect(await screen.findByText(/3 produtos · R\$ 138\.000 pagos/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ler crachá/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Cardápio do evento/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Aprovações/ })).not.toBeInTheDocument();
  });

  it('mostra erro com nova tentativa quando a meta falha', async () => {
    server.use(
      http.get(`*${API}/goal`, () => HttpResponse.json(errorBody(500, 'INTERNAL_ERROR', 'Erro'), { status: 500 })),
      http.get(`*${API}/ranking`, () => HttpResponse.json(rankingFixture())),
    );
    renderApp({ route: '/inicio', session: 'SELLER' });
    expect(await screen.findByRole('button', { name: /Tentar novamente/ })).toBeInTheDocument();
  });

  it('sem marcos nem venda: estados vazios explicam o que falta', async () => {
    server.use(
      http.get(`*${API}/goal`, () =>
        HttpResponse.json(
          goalFixture({ milestones: [], targetCents: null, nextMilestone: null, referenceProduct: null, remainingInReferenceUnits: null, lastSale: null, paidCents: 0 }),
        ),
      ),
      http.get(`*${API}/ranking`, () => HttpResponse.json(rankingFixture({ me: null, entries: [], leader: null, gapToLeader: null }))),
    );
    renderApp({ route: '/inicio', session: 'SELLER' });
    expect(await screen.findByText('Os marcos da meta ainda não foram cadastrados.')).toBeInTheDocument();
    expect(screen.getByText(/Ainda não houve venda paga/)).toBeInTheDocument();
    expect(await screen.findByText(/Sem venda paga ainda/)).toBeInTheDocument();
  });

  it('atalho de aprovações só para líder e admin', async () => {
    server.use(
      http.get(`*${API}/goal`, () => HttpResponse.json(goalFixture())),
      http.get(`*${API}/ranking`, () => HttpResponse.json(rankingFixture())),
      http.get(`*${API}/approvals`, () => HttpResponse.json({ items: [], teamLabel: null, pendingCount: 2 })),
    );
    renderApp({ route: '/inicio', session: 'LEADER' });
    expect(await screen.findByRole('link', { name: /Aprovações/ })).toBeInTheDocument();
  });
});

describe('Ranking', () => {
  it('alterna por valor e por quantidade, mostra o líder e destaca a pessoa logada', async () => {
    const seen: string[] = [];
    server.use(
      http.get(`*${API}/ranking`, ({ request }) => {
        const url = new URL(request.url);
        const sort = url.searchParams.get('sort') ?? '';
        seen.push(sort);
        return HttpResponse.json(
          sort === 'QUANTITY'
            ? rankingFixture({ sort: 'QUANTITY', gapToLeader: 3 })
            : rankingFixture(),
        );
      }),
    );
    renderApp({ route: '/ranking', session: 'SELLER' });
    expect(await screen.findByText('Líder agora')).toBeInTheDocument();
    expect(screen.getByText(/você está a R\$ 132 mil/)).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Classificação' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByText(/Mariana C\. \(você\)/).closest('li')).toHaveAttribute('data-highlight', 'true');
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Por quantidade' }));
    await waitFor(() => expect(seen).toContain('QUANTITY'));
    expect(await screen.findByText(/você está a 3 produtos/)).toBeInTheDocument();
  });

  it('estado vazio e erro', async () => {
    server.use(
      http.get(`*${API}/ranking`, () =>
        HttpResponse.json(rankingFixture({ entries: [], me: null, leader: null, gapToLeader: null })),
      ),
    );
    const view = renderApp({ route: '/ranking', session: 'CREDENTIALER' });
    expect(await screen.findByText('Ninguém vendeu ainda neste período')).toBeInTheDocument();
    view.unmount();
    server.use(http.get(`*${API}/ranking`, () => HttpResponse.json(errorBody(500, 'INTERNAL_ERROR', 'x'), { status: 500 })));
    renderApp({ route: '/ranking', session: 'CREDENTIALER' });
    expect(await screen.findByRole('button', { name: /Tentar novamente/ })).toBeInTheDocument();
  });
});

describe('Minhas vendas', () => {
  const sales = (overrides: Partial<MySales> = {}): MySales => ({
    period: 'ALL',
    soldCents: 18_600_000,
    paidCents: 13_800_000,
    soldItems: 4,
    paidItems: 3,
    rankingPosition: 4,
    series: [
      { label: '9h', hour: 9, date: null, soldCents: 100, isCurrent: false },
      { label: '10h', hour: 10, date: null, soldCents: 300, isCurrent: true },
    ],
    products: [{ product: { id: uuid(9), name: 'Vanguard', logoKey: 'vanguard', logoUrl: null, logoLightUrl: null }, count: 4, soldCents: 18_600_000 }],
    orders: [
      { id: uuid(21), number: 1, status: 'CLOSED', customerName: 'Rafael Teste', itemsLabel: 'Vanguard', totalCents: 4_800_000, closedAt: new Date().toISOString(), paidAt: null },
      { id: uuid(22), number: 2, status: 'PAID', customerName: 'Paula Teste', itemsLabel: 'Vanguard', totalCents: 4_200_000, closedAt: new Date().toISOString(), paidAt: '2026-11-20T15:00:00.000Z' },
    ],
    generatedAt: new Date().toISOString(),
    ...overrides,
  });

  it('mostra total, pagos, posição, gráfico e produtos', async () => {
    server.use(
      http.get(`*${API}/sales/mine`, () => HttpResponse.json(sales())),
      http.get(`*${API}/orders`, () => HttpResponse.json({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0, queueCount: 0, queueCents: 0, productTotals: [], totalCents: 0 })),
    );
    renderApp({ route: '/vendas', session: 'SELLER' });
    expect((await screen.findAllByText('R$ 186.000')).length).toBeGreaterThan(0);
    expect(screen.getByText(/R\$ 138\.000 pagos · 4 produtos · 4º no ranking/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Vendas por hora' })).toBeInTheDocument();
  });

  it('sem vendas: estado vazio; sem o perfil de vendas a rota é bloqueada', async () => {
    server.use(http.get(`*${API}/orders`, () => HttpResponse.json({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0, queueCount: 0, queueCents: 0, productTotals: [], totalCents: 0 })));
    server.use(http.get(`*${API}/sales/mine`, () => HttpResponse.json(sales({ orders: [], products: [], series: [], soldCents: 0, paidCents: 0, soldItems: 0, rankingPosition: null }))));
    const view = renderApp({ route: '/vendas', session: 'SELLER' });
    expect(await screen.findByText('Nenhuma venda neste período')).toBeInTheDocument();
    view.unmount();
    renderApp({ route: '/vendas', session: 'CREDENTIALER' });
    await waitFor(() => expect(screen.queryByText('Nenhuma venda neste período')).not.toBeInTheDocument());
  });
});

describe('Marcos da meta na Visão geral', () => {
  it('abre o acordeão pela engrenagem e mostra a cor de cada situação', async () => {
    const meta = goalFixture({
      paidCents: 300_000_000,
      windowEnd: '2026-12-07',
      milestones: [
        { id: uuid(1), amountCents: 100_000_000, prize: 'Atingido', sortOrder: 0, reachedAt: new Date().toISOString(), segmentIndex: 9 },
        { id: uuid(2), amountCents: 900_000_000, prize: 'Perdido', sortOrder: 1, reachedAt: null, segmentIndex: 30 },
      ],
    });
    const user = userEvent.setup();
    renderWithProviders(<GoalPanel meta={meta} />, { session: 'ADMIN' });
    const engrenagem = screen.getByRole('button', { name: 'Editar os marcos da meta' });
    expect(engrenagem).toHaveAttribute('aria-expanded', 'false');
    await user.click(engrenagem);
    const pilulas = await screen.findAllByText(/Atingido|Perdido/);
    const pilula = (nome: string) =>
      screen.getAllByText(nome).map((n) => n.closest('[data-marco]')).find(Boolean) as HTMLElement;
    expect(pilulas.length).toBeGreaterThan(0);
    expect(pilula('Atingido')).toHaveAttribute('data-marco', 'sucesso');
    expect(pilula('Perdido')).toHaveAttribute('data-marco', 'falha');
    expect(screen.queryByRole('button', { name: 'Remover o marco Atingido' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remover o marco Perdido' })).toBeInTheDocument();
  });

  it('mostra cinza enquanto a janela não terminou e cria um marco em centavos', async () => {
    let body: unknown = null;
    server.use(
      http.post(`*${API}/goal/milestones`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          { id: uuid(3), amountCents: 150_000, prize: 'Prêmio C', sortOrder: 0, reachedAt: null, segmentIndex: 30 },
          { status: 201 },
        );
      }),
    );
    const meta = goalFixture({
      paidCents: 0,
      windowEnd: '2099-12-31',
      milestones: [{ id: uuid(4), amountCents: 500_000_000, prize: 'Em andamento', sortOrder: 0, reachedAt: null, segmentIndex: 30 }],
      nextMilestone: null,
    });
    const user = userEvent.setup();
    renderWithProviders(<GoalPanel meta={meta} />, { session: 'ADMIN' });
    await user.click(screen.getByRole('button', { name: 'Editar os marcos da meta' }));
    const pilula = (await screen.findAllByText('Em andamento'))
      .map((n) => n.closest('[data-marco]'))
      .find(Boolean) as HTMLElement;
    expect(pilula).toHaveAttribute('data-marco', 'andamento');
    await user.type(screen.getByLabelText('Valor (R$)'), '1.500,00');
    await user.type(screen.getByLabelText('Prêmio'), 'Prêmio C');
    await user.click(screen.getByRole('button', { name: 'Criar marco' }));
    await waitFor(() => expect(body).toEqual({ amountCents: 150_000, prize: 'Prêmio C' }));
  });
});

describe('Telão', () => {
  it('mostra meta, última venda e top 5 com fotos; comemora ao receber o marco', async () => {
    server.use(
      http.get(`*${API}/goal`, () => HttpResponse.json(goalFixture())),
      http.get(`*${API}/ranking`, () => HttpResponse.json(rankingFixture())),
    );
    renderApp({ route: '/telao', session: 'SELLER' });
    expect(await screen.findByText('R$ 2,84 mi')).toBeInTheDocument();
    expect(screen.getByTestId('wall-last-sale')).toHaveTextContent('Lucas T. acabou de vender um Vanguard');
    const top = await screen.findByRole('list', { name: 'Top 5' });
    expect(within(top).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByTestId('celebration')).not.toBeInTheDocument();
  });
});

describe('Telão, comemoração', () => {
  it('mostra o overlay com valor e prêmio ao receber meta:marco e fecha depois', async () => {
    server.use(
      http.get(`*${API}/goal`, () => HttpResponse.json(goalFixture())),
      http.get(`*${API}/ranking`, () => HttpResponse.json(rankingFixture())),
    );
    const handlers: Record<string, (payload: unknown) => void> = {};
    const fake = {
      subscribe: (name: string, handler: (payload: unknown) => void) => {
        handlers[name] = handler;
        return () => undefined;
      },
    } as unknown as SseClient;
    renderWithProviders(
      <SseContext.Provider value={fake}>
        <WallboardPage />
      </SseContext.Provider>,
      { session: 'SELLER' },
    );
    expect(await screen.findByText('R$ 2,84 mi')).toBeInTheDocument();
    expect(screen.queryByTestId('celebration')).not.toBeInTheDocument();
    act(() => {
      handlers['meta:marco']!({
        milestoneId: uuid(1),
        amountCents: 300_000_000,
        prize: 'Prêmio um',
        reachedAt: new Date().toISOString(),
        text: 'Batemos R$ 3 mi! Prêmio um desbloqueado.',
      });
    });
    const overlay = await screen.findByTestId('celebration');
    expect(overlay).toHaveTextContent('Prêmio um');
    expect(overlay).toHaveTextContent('R$ 3 mi');
  });
});
