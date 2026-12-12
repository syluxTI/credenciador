import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

const ST = '66666666-6666-4666-8666-666666666661';

function mockStations() {
  server.use(
    http.get('*/api/v1/badge-labels/stations', () =>
      HttpResponse.json({ items: [{ id: ST, name: 'Portão A', printer: null, userName: 'Caio', lastSeenAt: new Date().toISOString(), online: true }] }),
    ),
  );
}

describe('menu de Configurações (admin)', () => {
  it('no Início, só o admin vê a engrenagem; a folha lista impressão, usuários e afins e os hosts ligados', async () => {
    mockStations();
    const { router } = renderApp({ route: '/inicio', session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('button', { name: 'Configurações' }));
    const sheet = await screen.findByTestId('settings-sheet');
    expect(within(sheet).getByRole('link', { name: /Computador de impressão \(host\)/ })).toHaveAttribute('href', '/credenciamento/impressao');
    expect(within(sheet).getByRole('link', { name: /Usuários da equipe/ })).toHaveAttribute('href', '/painel/equipe');
    expect(within(sheet).getByRole('link', { name: /Etiquetas em lote/ })).toHaveAttribute('href', '/painel/etiquetas');
    expect(within(sheet).getByRole('link', { name: /Evento/ })).toHaveAttribute('href', '/painel/evento');
    expect(await within(sheet).findByText('Portão A')).toBeInTheDocument();
    // Tocar num link navega e fecha a folha (o menu não tem rota própria).
    await userEvent.click(within(sheet).getByRole('link', { name: /Usuários da equipe/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/painel/equipe'));
    await waitFor(() => expect(screen.queryByTestId('settings-sheet')).not.toBeInTheDocument());
  });

  it('vendedor e credenciador não veem o menu de Configurações', async () => {
    for (const session of ['SELLER', 'CREDENTIALER'] as const) {
      const view = renderApp({ route: '/inicio', session });
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('button', { name: 'Configurações' })).not.toBeInTheDocument();
      view.unmount();
    }
  });
});

const ZERO = {
  orders: 0, orderItems: 0, payments: 0, receiptFiles: 0, discountRequests: 0, cancellationRequests: 0, validations: 0, incidents: 0,
  labelPrints: 0, printJobs: 0, whatsappContacts: 0, notices: 0, assistantMessages: 0, contactChanges: 0, customers: 0, tickets: 0,
  imports: 0, ticketsReverted: 0, ticketsUnrevoked: 0, customersContactReverted: 0, milestonesReopened: 0,
  oldOrdersKept: 0, oldTicketsKept: 0, oldCustomersKept: 0,
};

function mockReset(
  overrides: { allowed?: boolean; reason?: string | null; canMarkBaseline?: boolean; baselineAt?: string | null; counts?: Partial<typeof ZERO> } = {},
) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const counts = { ...ZERO, orders: 3, payments: 2, validations: 5, ticketsReverted: 1, milestonesReopened: 1, ...overrides.counts };
  server.use(
    http.get('*/api/v1/badge-labels/stations', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/events/current/reset', () =>
      HttpResponse.json({
        baselineAt: overrides.baselineAt === undefined ? '2026-11-18T23:17:52.000Z' : overrides.baselineAt,
        allowedUntil: '2026-11-20T03:00:00.000Z',
        allowed: overrides.allowed ?? true,
        reason: overrides.reason ?? null,
        canMarkBaseline: overrides.canMarkBaseline ?? true,
        preview: counts,
      }),
    ),
    http.post('*/api/v1/events/current/reset', async ({ request }) => {
      calls.push({ method: 'POST', url: request.url, body: await request.json() });
      return HttpResponse.json({ baselineAt: '2026-11-18T23:17:52.000Z', resetAt: new Date().toISOString(), counts }, { status: 201 });
    }),
    http.put('*/api/v1/events/current/reset-baseline', async ({ request }) => {
      calls.push({ method: 'PUT', url: request.url, body: await request.json() });
      return HttpResponse.json({ baselineAt: new Date().toISOString() });
    }),
  );
  return calls;
}

describe('seção Evento real (reset)', () => {
  it('mostra o ponto de partida, a prévia, exige digitar RESETAR e mostra o resultado', async () => {
    const calls = mockReset();
    renderApp({ route: '/inicio', session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('button', { name: 'Configurações' }));
    const section = await screen.findByTestId('settings-event-reset');
    expect(await within(section).findByText(/18\/11 às 20h17/)).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Resetar para o evento real' }));
    const dialog = await screen.findByRole('dialog', { name: 'Resetar para o evento real' });
    expect(within(dialog).getByText('3 pedidos')).toBeInTheDocument();
    expect(within(dialog).getByText(/A equipe e os perfis atribuídos continuam/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Resetar agora' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Digite RESETAR/), 'RESETA');
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Digite RESETAR/), 'R');
    await userEvent.click(confirm);
    expect(await screen.findByTestId('reset-result')).toHaveTextContent('3 pedidos');
    expect(calls).toEqual([expect.objectContaining({ method: 'POST', body: { confirm: 'RESETAR' } })]);
  });

  it('fora do prazo, os botões ficam desabilitados e a explicação aparece', async () => {
    mockReset({ allowed: false, reason: 'O reset só é permitido antes do início do evento.', canMarkBaseline: false });
    renderApp({ route: '/inicio', session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('button', { name: 'Configurações' }));
    const section = await screen.findByTestId('settings-event-reset');
    expect(await within(section).findByText(/antes do início do evento/)).toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Resetar para o evento real' })).toBeDisabled();
    expect(within(section).getByRole('button', { name: 'Marcar agora como ponto de partida' })).toBeDisabled();
  });

  it('sem ponto de partida: o reset fica desabilitado, mas dá para marcar o ponto', async () => {
    mockReset({ allowed: false, reason: 'O ponto de partida ainda não foi definido para este evento.', baselineAt: null });
    renderApp({ route: '/inicio', session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('button', { name: 'Configurações' }));
    const section = await screen.findByTestId('settings-event-reset');
    expect(await within(section).findByText(/ainda não definido/)).toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'Resetar para o evento real' })).toBeDisabled();
    expect(within(section).getByRole('button', { name: 'Marcar agora como ponto de partida' })).toBeEnabled();
  });

  it('avisa o que fica como está (registros anteriores alterados depois do ponto)', async () => {
    mockReset({ counts: { oldOrdersKept: 2, oldTicketsKept: 1 } });
    renderApp({ route: '/inicio', session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('button', { name: 'Configurações' }));
    const section = await screen.findByTestId('settings-event-reset');
    await userEvent.click(await within(section).findByRole('button', { name: 'Resetar para o evento real' }));
    const dialog = await screen.findByRole('dialog', { name: 'Resetar para o evento real' });
    expect(within(dialog).getByText('Fica como está (confira depois)')).toBeInTheDocument();
    expect(within(dialog).getByText(/^2 pedidos anteriores ao ponto/)).toBeInTheDocument();
    expect(within(dialog).getByText(/^1 ingresso anterior ao ponto restaurado, transferido ou alterado por importação/)).toBeInTheDocument();
  });

  it('marcar agora exige digitar MARCAR', async () => {
    const calls = mockReset();
    renderApp({ route: '/inicio', session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('button', { name: 'Configurações' }));
    const section = await screen.findByTestId('settings-event-reset');
    await userEvent.click(await within(section).findByRole('button', { name: 'Marcar agora como ponto de partida' }));
    const dialog = await screen.findByRole('dialog', { name: 'Marcar agora como ponto de partida' });
    const confirm = within(dialog).getByRole('button', { name: 'Marcar agora' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Digite MARCAR/), 'MARCAR');
    await userEvent.click(confirm);
    await waitFor(() => expect(calls).toEqual([expect.objectContaining({ method: 'PUT', body: { confirm: 'MARCAR' } })]));
  });
});
