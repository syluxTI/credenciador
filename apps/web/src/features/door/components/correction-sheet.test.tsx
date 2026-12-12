import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { eventFixture } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { API, server } from '@/test/server';
import { CorrectionSheet } from './CorrectionSheet';

const TICKET_ID = '01936f2a-0000-7000-8000-000000000002';
const CUSTOMER_ID = '01936f2a-0000-7000-8000-000000000001';
const GOLD_ID = '01936f2a-0000-7000-8000-0000000000a1';
const VIP_ID = '01936f2a-0000-7000-8000-0000000000a2';

const view = {
  customer: {
    id: CUSTOMER_ID,
    name: 'Maria Souza',
    documentMasked: '***.456.789-**',
    documentType: 'CPF',
    company: null,
  },
  ticket: {
    id: TICKET_ID,
    status: 'PENDING',
    category: 'Gold',
    categoryId: GOLD_ID,
    area: 'Imprensa',
    source: 'SPREADSHEET',
    externalTicketId: null,
    externalOrderId: null,
    validatedAt: null,
    validatedByName: null,
  },
  label: null,
};

const category = (id: string, name: string, tier: string) => ({
  id,
  name,
  tier,
  ticketCount: 1,
  activeTodayCount: 0,
});

function mockApi() {
  const bodies: unknown[] = [];
  server.use(
    http.get(`*${API}/badge-labels/tickets/:id/view`, () => HttpResponse.json(view)),
    http.get(`*${API}/events/${eventFixture.id}/categories`, () =>
      HttpResponse.json({ items: [category(GOLD_ID, 'Gold', 'GOLD'), category(VIP_ID, 'VIP', 'VIP')] }),
    ),
    http.post(`*${API}/checkin/corrections`, async ({ request }) => {
      bodies.push(await request.json());
      return HttpResponse.json({
        customerId: CUSTOMER_ID,
        name: 'Maria Souza',
        company: null,
        jobTitle: null,
        incidentId: TICKET_ID,
      });
    }),
  );
  return bodies;
}

const renderSheet = (canEditTicket: boolean, onCorrected = vi.fn()) =>
  renderWithProviders(
    <CorrectionSheet
      open
      onOpenChange={() => undefined}
      ticketId={TICKET_ID}
      name="Maria Souza"
      company={null}
      canEditTicket={canEditTicket}
      onCorrected={onCorrected}
    />,
    { session: 'CREDENTIALER' },
  );

describe('CorrectionSheet: tipo e área do ingresso', () => {
  it('credenciador troca o tipo e a área e só o que mudou vai no pedido', async () => {
    const bodies = mockApi();
    const onCorrected = vi.fn();
    renderSheet(true, onCorrected);
    const area = await screen.findByTestId('correction-area');
    expect(area).toHaveValue('Imprensa');
    await userEvent.click(screen.getByRole('combobox', { name: 'Tipo do ingresso' }));
    await userEvent.click(await screen.findByRole('option', { name: 'VIP' }));
    await userEvent.clear(area);
    await userEvent.type(area, 'Staff');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar correção' }));
    await waitFor(() => expect(onCorrected).toHaveBeenCalled());
    expect(bodies).toEqual([{ ticketId: TICKET_ID, area: 'Staff', categoryId: VIP_ID }]);
  });

  it('área em branco tira a área da etiqueta e "Sem tipo" tira o tipo', async () => {
    const bodies = mockApi();
    const onCorrected = vi.fn();
    renderSheet(true, onCorrected);
    await userEvent.clear(await screen.findByTestId('correction-area'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Tipo do ingresso' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Sem tipo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar correção' }));
    await waitFor(() => expect(onCorrected).toHaveBeenCalled());
    expect(bodies).toEqual([{ ticketId: TICKET_ID, area: '', categoryId: null }]);
  });

  it('sem os dados do ingresso, tipo e área não aparecem', async () => {
    renderSheet(false);
    expect(await screen.findByRole('button', { name: 'Salvar correção' })).toBeInTheDocument();
    expect(screen.queryByTestId('correction-area')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Tipo do ingresso' })).toBeNull();
  });
});
