import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { resetPrintLabelsForTests, resetPrintTargetForTests, savePrintLabels, savePrintTarget } from '@/features/door/label/label-config';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';

const printLabels = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/features/door/label/print', () => ({ printLabels }));

const user = userEvent.setup();
const TICKET_ID = '44444444-4444-4444-8444-444444444441';
const iso = '2026-11-01T12:00:00.000Z';

const ticket = (over: Record<string, unknown> = {}) => ({
  id: TICKET_ID,
  status: 'PENDING',
  source: 'EDUZZ',
  category: 'VIP',
  origin: 'SALE',
  checkinDays: ['2026-11-20'],
  customer: { id: '33333333-3333-4333-8333-333333333331', name: 'Maria Souza', documentMasked: '***.456.789-**', documentType: 'CPF' },
  externalOrderId: 'PED-1',
  externalTicketId: 'EXT-1',
  digitalIssuedAt: iso,
  validatedAt: null,
  validatedByName: null,
  createdAt: iso,
  event: { id: '11111111-1111-4111-8111-111111111111', name: 'Congresso Teste 2026' },
  importId: null,
  tokenVersion: 0,
  revokedAt: null,
  revokedReason: null,
  updatedAt: iso,
  validations: [],
  ...over,
});

afterEach(() => {
  resetPrintLabelsForTests();
  resetPrintTargetForTests();
  printLabels.mockClear();
});

describe('Ingressos (administração)', () => {
  it('lista ingressos e abre o detalhe', async () => {
    server.use(
      http.get(`*${API}/events/:id/categories`, () => HttpResponse.json({ items: [] })),
      http.get(`*${API}/tickets`, () =>
        HttpResponse.json({ items: [ticket()], page: 1, pageSize: 20, total: 1, totalPages: 1 }),
      ),
      http.get(`*${API}/tickets/${TICKET_ID}`, () => HttpResponse.json(ticket())),
    );
    renderApp({ route: '/painel/ingressos', session: 'ADMIN' });
    await user.click(await screen.findByText('Maria Souza'));
    expect(await screen.findByRole('button', { name: /Revogar/ })).toBeInTheDocument();
    expect(screen.getByText('EXT-1')).toBeInTheDocument();
  });

  it('exige motivo e revoga o ingresso', async () => {
    let body: unknown = null;
    const current = () =>
      body ? ticket({ status: 'REVOKED', revokedAt: iso, revokedReason: 'Pagamento estornado' }) : ticket();
    server.use(
      http.get(`*${API}/tickets/${TICKET_ID}`, () => HttpResponse.json(current())),
      http.post(`*${API}/tickets/${TICKET_ID}/revoke`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(current());
      }),
    );
    renderApp({ route: `/painel/ingressos/${TICKET_ID}`, session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Revogar' }));
    await user.click(screen.getByRole('button', { name: 'Revogar ingresso' }));
    expect(await screen.findByText('Informe o motivo')).toBeInTheDocument();
    expect(body).toBeNull();
    await user.type(screen.getByLabelText(/Motivo da revogação/), 'Pagamento estornado');
    await user.click(screen.getByRole('button', { name: 'Revogar ingresso' }));
    await waitFor(() => expect(body).toEqual({ reason: 'Pagamento estornado' }));
    expect(await screen.findByRole('button', { name: /Restaurar/ })).toBeInTheDocument();
  });

  it('fecha a confirmação e recarrega quando a reemissão é recusada (409)', async () => {
    let calls = 0;
    server.use(
      http.get(`*${API}/tickets/${TICKET_ID}`, () => HttpResponse.json(ticket({ tokenVersion: 1 }))),
      http.post(`*${API}/tickets/${TICKET_ID}/reissue`, () =>
        ((calls += 1), HttpResponse.json(errorBody(409, 'TICKET_INVALID_STATE', 'Ingresso já utilizado.'), { status: 409 })),
      ),
    );
    renderApp({ route: `/painel/ingressos/${TICKET_ID}`, session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Reemitir QR Code' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('deixam de valer imediatamente');
    await user.click(
      Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Reemitir QR Code')!,
    );
    await waitFor(() => expect(calls).toBe(1));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('mostra o QR de credenciamento; ao reemitir, mostra o novo e oferece imprimir a etiqueta', async () => {
    let qrPayload = 'CRD1:ANTIGO0000000000000000000000000';
    const prints: unknown[] = [];
    server.use(
      http.get(`*${API}/tickets/${TICKET_ID}`, () => HttpResponse.json(ticket())),
      http.get(`*${API}/badge-labels/tickets/${TICKET_ID}`, () =>
        HttpResponse.json({
          ticketId: TICKET_ID,
          customerId: '33333333-3333-4333-8333-333333333331',
          name: 'Maria Souza',
          tier: 'VIP',
          category: 'VIP',
          qrPayload,
          printCount: 0,
          lastPrintedAt: null,
        }),
      ),
      http.post(`*${API}/tickets/${TICKET_ID}/reissue`, () => {
        qrPayload = 'CRD1:NOVO00000000000000000000000000000';
        return HttpResponse.json(ticket({ tokenVersion: 1 }));
      }),
      http.post(`*${API}/badge-labels/prints`, async ({ request }) => {
        prints.push(await request.json());
        return HttpResponse.json({ recorded: 1, replayed: false, items: [] });
      }),
    );
    savePrintLabels(true); // computador host: imprime neste aparelho
    renderApp({ route: `/painel/ingressos/${TICKET_ID}`, session: 'ADMIN' });
    expect(await screen.findByTestId('ticket-qr-code')).toBeInTheDocument();
    expect(screen.getByTestId('ticket-qr-prints')).toHaveTextContent('Etiqueta ainda não impressa.');
    await user.click(screen.getByRole('button', { name: 'Reemitir QR Code' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Reemitir QR Code')!);
    expect(await screen.findByText('Novo QR Code gerado')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.click(await screen.findByRole('button', { name: 'Imprimir etiqueta' }));
    await waitFor(() => expect(prints).toHaveLength(1));
    expect(printLabels).toHaveBeenCalledWith([expect.objectContaining({ qrPayload: 'CRD1:NOVO00000000000000000000000000000' })]);
    expect(prints[0]).toMatchObject({ kind: 'REPRINT', ticketIds: [TICKET_ID] });
  });

  it('celular do admin (não é host): "Imprimir etiqueta" manda ao computador escolhido em "Imprimir em", sem imprimir no aparelho', async () => {
    const ST_A = '66666666-6666-4666-8666-666666666661';
    const created: Record<string, unknown>[] = [];
    const job = (status: string) => ({
      id: '77777777-7777-4777-8777-777777777771',
      ticketId: TICKET_ID,
      name: 'Maria Souza',
      kind: 'REPRINT',
      status,
      stationId: ST_A,
      stationName: 'Portão A',
      printerName: null,
      requestedByName: 'Admin',
      error: null,
      createdAt: new Date().toISOString(),
      claimedAt: null,
      finishedAt: status === 'PRINTED' ? new Date().toISOString() : null,
    });
    server.use(
      http.get(`*${API}/tickets/${TICKET_ID}`, () => HttpResponse.json(ticket({ digitalIssuedAt: iso }))),
      http.get(`*${API}/badge-labels/tickets/${TICKET_ID}`, () =>
        HttpResponse.json({
          ticketId: TICKET_ID,
          customerId: '33333333-3333-4333-8333-333333333331',
          name: 'Maria Souza',
          tier: 'VIP',
          category: 'VIP',
          qrPayload: 'CRD1:ABC00000000000000000000000000000000',
          printCount: 0,
          lastPrintedAt: null,
        }),
      ),
      http.get(`*${API}/badge-labels/stations`, () =>
        HttpResponse.json({ items: [{ id: ST_A, name: 'Portão A', printer: null, userName: 'Caio', lastSeenAt: new Date().toISOString(), online: true }] }),
      ),
      http.post(`*${API}/badge-labels/print-jobs`, async ({ request }) => {
        created.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(job('PENDING'), { status: 201 });
      }),
      http.get(`*${API}/badge-labels/print-jobs/:id`, () => HttpResponse.json(job('PRINTED'))),
    );
    savePrintLabels(false);
    renderApp({ route: `/painel/ingressos/${TICKET_ID}`, session: 'ADMIN' });
    expect(await screen.findByTestId('ticket-qr-code')).toBeInTheDocument();
    await screen.findByTestId('print-target');
    act(() => savePrintTarget(ST_A)); // escolhe "Portão A" em "Imprimir em"
    await waitFor(() => expect(screen.getByRole('button', { name: 'Imprimir etiqueta' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Imprimir etiqueta' }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ ticketId: TICKET_ID, kind: 'REPRINT', stationId: ST_A });
    expect(await screen.findByTestId('label-remote-status')).toBeInTheDocument();
    expect(printLabels).not.toHaveBeenCalled();
  });

  it('ingresso revogado não mostra QR de credenciamento', async () => {
    server.use(http.get(`*${API}/tickets/${TICKET_ID}`, () => HttpResponse.json(ticket({ status: 'REVOKED', revokedAt: iso, revokedReason: 'Estorno' }))));
    renderApp({ route: `/painel/ingressos/${TICKET_ID}`, session: 'ADMIN' });
    expect(await screen.findByText('Ingresso sem autorização')).toBeInTheDocument();
    expect(screen.queryByTestId('ticket-qr')).not.toBeInTheDocument();
  });
});
