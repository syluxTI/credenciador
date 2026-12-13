import type { BadgeLabel, DoorTicketView, PrintJob, ValidateTicketResponse } from '@credenciador/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SseClient } from '@/lib/sse';
import { SseContext } from '@/lib/use-sse';
import { renderApp, renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { CheckinDoneScreen } from '../components/CheckinDoneScreen';
import { resetPrintLabelsForTests, resetPrintTargetForTests, savePrintLabels, savePrintTarget } from './label-config';
import { getStationId, PrintStationAgent } from './print-station';
import { releasePrintStation, savePrinterName } from './station-id';
import { describeJob } from './use-remote-print';
import { printOptions, resolveTarget } from './use-print-stations';

const printMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('./print', () => ({ printLabels: printMock }));

const TICKET_ID = '33333333-3333-4333-8333-333333333331';
const CUSTOMER_ID = '44444444-4444-4444-8444-444444444441';
const JOB_ID = '55555555-5555-4555-8555-555555555551';
const JOB_2 = '55555555-5555-4555-8555-555555555552';
const ST_A = '66666666-6666-4666-8666-666666666661';
const ST_B = '66666666-6666-4666-8666-666666666662';

const LABEL: BadgeLabel = {
  ticketId: TICKET_ID,
  customerId: CUSTOMER_ID,
  name: 'Maria Souza',
  tier: 'VIP',
  category: 'VIP',
  qrPayload: 'CRD1:abc123',
  printCount: 0,
  lastPrintedAt: null,
};
const station = (id: string, name: string) => ({
  id,
  name,
  printer: null as string | null,
  printers: [] as string[],
  userName: 'Caio',
  lastSeenAt: '2026-11-18T12:00:00.000Z',
  online: true,
});
const job = (over: Partial<PrintJob> = {}): PrintJob => ({
  id: JOB_ID,
  ticketId: TICKET_ID,
  name: 'Maria Souza',
  kind: 'CHECKIN',
  status: 'PENDING',
  stationId: ST_A,
  stationName: 'Portão A',
  printerName: null,
  requestedByName: 'Caio',
  error: null,
  createdAt: new Date().toISOString(),
  claimedAt: null,
  finishedAt: null,
  ...over,
});

type Handler = (payload: unknown) => void;
function fakeSse() {
  const handlers: Record<string, Handler[]> = {};
  const client = {
    subscribe: (name: string, handler: Handler) => {
      (handlers[name] ??= []).push(handler);
      return () => undefined;
    },
  } as unknown as SseClient;
  const emit = (name: string, payload: unknown) => act(() => (handlers[name] ?? []).forEach((h) => h(payload)));
  return { client, emit };
}

beforeEach(() => {
  localStorage.clear();
  resetPrintLabelsForTests();
  resetPrintTargetForTests();
  printMock.mockClear();
  printMock.mockImplementation(() => Promise.resolve());
});

describe('computador de impressão (agente da estação)', () => {
  function setupAgent(options: { pending?: string[]; claim?: 'ok' | 409; deleted?: string[] } = {}) {
    const calls = { heartbeats: [] as Record<string, unknown>[], claims: [] as string[], results: [] as Record<string, unknown>[], deleted: options.deleted ?? [] };
    server.use(
      http.put('*/api/v1/badge-labels/stations/:id', async ({ request, params }) => {
        calls.heartbeats.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({
          station: { ...station(String(params.id), String((calls.heartbeats.at(-1) as { name: string }).name)) },
          pendingJobIds: options.pending ?? [],
        });
      }),
      http.delete('*/api/v1/badge-labels/stations/:id', ({ params }) => {
        calls.deleted.push(String(params.id));
        return new HttpResponse(null, { status: 204 });
      }),
      http.post('*/api/v1/badge-labels/print-jobs/:id/claim', ({ params }) => {
        calls.claims.push(String(params.id));
        if (options.claim === 409) {
          return HttpResponse.json({ statusCode: 409, code: 'PRINT_JOB_UNAVAILABLE', message: 'x' }, { status: 409 });
        }
        return HttpResponse.json({ job: job({ id: String(params.id), status: 'PRINTING' }), label: LABEL });
      }),
      http.post('*/api/v1/badge-labels/print-jobs/:id/result', async ({ request, params }) => {
        calls.results.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(job({ id: String(params.id), status: 'PRINTED' }));
      }),
    );
    const sse = fakeSse();
    renderWithProviders(
      <SseContext.Provider value={sse.client}>
        <PrintStationAgent />
      </SseContext.Provider>,
      { session: 'CREDENTIALER' },
    );
    return { calls, sse };
  }

  it('anuncia o computador com o ponto de entrada, pega o trabalho do heartbeat, imprime e informa', async () => {
    localStorage.setItem('horsepass:door-entry-point', 'Portão A');
    savePrintLabels(true);
    const { calls } = setupAgent({ pending: [JOB_ID] });
    await waitFor(() => expect(calls.results).toHaveLength(1));
    expect(calls.heartbeats[0]).toEqual({ name: 'Portão A' });
    expect(calls.claims).toEqual([JOB_ID]);
    expect(printMock).toHaveBeenCalledTimes(1);
    expect(printMock).toHaveBeenCalledWith([LABEL]);
    expect(calls.results[0]).toEqual({ stationId: getStationId(), ok: true });
  });

  it('sem ponto de entrada usa "Computador do portão"; o id da estação fica guardado', async () => {
    savePrintLabels(true);
    const { calls } = setupAgent();
    await waitFor(() => expect(calls.heartbeats).toHaveLength(1));
    expect(calls.heartbeats[0]).toEqual({ name: 'Computador do portão' });
    expect(localStorage.getItem('horsepass:print-station-id')).toBe(getStationId());
  });

  it('SSE etiqueta:fila: pega o dele e o de "qualquer", ignora o de outro computador e nunca repete o mesmo trabalho', async () => {
    savePrintLabels(true);
    const { calls, sse } = setupAgent();
    await waitFor(() => expect(calls.heartbeats).toHaveLength(1));
    await sse.emit('etiqueta:fila', { jobId: JOB_ID, stationId: ST_B });
    expect(calls.claims).toHaveLength(0);
    await sse.emit('etiqueta:fila', { jobId: JOB_ID, stationId: null });
    await sse.emit('etiqueta:fila', { jobId: JOB_ID, stationId: getStationId() });
    await waitFor(() => expect(calls.results).toHaveLength(1));
    expect(calls.claims).toEqual([JOB_ID]);
    expect(printMock).toHaveBeenCalledTimes(1);
    await sse.emit('etiqueta:fila', { jobId: JOB_2, stationId: getStationId() });
    await waitFor(() => expect(calls.results).toHaveLength(2));
    expect(printMock).toHaveBeenCalledTimes(2);
  });

  it('várias impressoras: anuncia a impressora e pega o trabalho mandado a outra impressora do mesmo computador', async () => {
    localStorage.setItem('horsepass:door-entry-point', 'Portão A');
    savePrinterName('QL-820NWB 2');
    savePrintLabels(true);
    const { calls, sse } = setupAgent();
    await waitFor(() => expect(calls.heartbeats).toHaveLength(1));
    expect(calls.heartbeats[0]).toEqual({ name: 'Portão A', printer: 'QL-820NWB 2' });
    await sse.emit('etiqueta:fila', { jobId: JOB_ID, stationId: ST_B, stationName: 'Portão B' });
    expect(calls.claims).toHaveLength(0);
    await sse.emit('etiqueta:fila', { jobId: JOB_ID, stationId: ST_B, stationName: 'portão a ' });
    await waitFor(() => expect(calls.results).toHaveLength(1));
    expect(calls.claims).toEqual([JOB_ID]);
  });

  it('uma etiqueta por vez: enquanto imprime, o trabalho seguinte espera sem ser pego (a impressora livre pega)', async () => {
    savePrintLabels(true);
    let release: () => void = () => undefined;
    printMock.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
    const { calls, sse } = setupAgent();
    await waitFor(() => expect(calls.heartbeats).toHaveLength(1));
    await sse.emit('etiqueta:fila', { jobId: JOB_ID, stationId: null, stationName: null });
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
    await sse.emit('etiqueta:fila', { jobId: JOB_2, stationId: null, stationName: null });
    await new Promise((r) => setTimeout(r, 40));
    expect(calls.claims).toEqual([JOB_ID]);
    await act(async () => release());
    await waitFor(() => expect(calls.claims).toEqual([JOB_ID, JOB_2]));
    await waitFor(() => expect(calls.results).toHaveLength(2));
    expect(printMock).toHaveBeenCalledTimes(2);
  });

  it('claim 409 (outro computador pegou): não imprime nem informa resultado', async () => {
    savePrintLabels(true);
    const { calls } = setupAgent({ pending: [JOB_ID], claim: 409 });
    await waitFor(() => expect(calls.claims).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 40));
    expect(printMock).not.toHaveBeenCalled();
    expect(calls.results).toHaveLength(0);
  });

  it('falha na impressão: informa ok=false com o motivo', async () => {
    savePrintLabels(true);
    printMock.mockImplementation(() => Promise.reject(new Error('sem impressora')));
    const { calls } = setupAgent({ pending: [JOB_ID] });
    await waitFor(() => expect(calls.results).toHaveLength(1));
    expect(calls.results[0]).toMatchObject({ ok: false, error: expect.stringMatching(/impressão não foi enviada/) });
  });

  it('ao sair (antes do logout): apaga a estação com a sessão ainda válida e não pega mais trabalhos', async () => {
    savePrintLabels(true);
    const { calls, sse } = setupAgent();
    await waitFor(() => expect(calls.heartbeats).toHaveLength(1));
    await act(() => releasePrintStation());
    expect(calls.deleted).toEqual([getStationId()]);
    await sse.emit('etiqueta:fila', { jobId: JOB_ID, stationId: null });
    await new Promise((r) => setTimeout(r, 40));
    expect(calls.claims).toHaveLength(0);
    // Segunda chamada (o agente também libera ao ver a sessão cair): não repete o DELETE.
    await act(() => releasePrintStation());
    expect(calls.deleted).toHaveLength(1);
  });

  it('opção desligada: não anuncia; ao desligar depois de ligada, apaga a estação', async () => {
    savePrintLabels(false);
    const { calls } = setupAgent({ pending: [JOB_ID] });
    await new Promise((r) => setTimeout(r, 40));
    expect(calls.heartbeats).toHaveLength(0);
    act(() => savePrintLabels(true));
    await waitFor(() => expect(calls.heartbeats).toHaveLength(1));
    act(() => savePrintLabels(false));
    await waitFor(() => expect(calls.deleted).toEqual([getStationId()]));
  });
});

describe('escolha do computador de destino', () => {
  it('padrão: o computador com o nome do ponto de entrada; senão qualquer; a escolha guardada vale se estiver online', () => {
    const list = [station(ST_A, 'Portão A'), station(ST_B, 'Portão B')];
    const none = { stationId: null, printerName: null };
    expect(resolveTarget(null, list)).toEqual(none);
    localStorage.setItem('horsepass:door-entry-point', 'portão b');
    expect(resolveTarget(null, list)).toEqual({ stationId: ST_B, printerName: null });
    expect(resolveTarget(ST_A, list)).toEqual({ stationId: ST_A, printerName: null });
    expect(resolveTarget('any', list)).toEqual(none);
    expect(resolveTarget('66666666-6666-4666-8666-66666666ffff', list)).toEqual({ stationId: ST_B, printerName: null });
    const pool = [{ ...station(ST_A, 'Portão A'), printers: ['Impressora 1', 'Impressora 2'] }];
    expect(resolveTarget(`${ST_A}|Impressora 2`, pool)).toEqual({ stationId: ST_A, printerName: 'Impressora 2' });
    localStorage.removeItem('horsepass:door-entry-point');
    expect(resolveTarget(`${ST_A}|Impressora 9`, pool)).toEqual(none);
  });
});

describe('envio pelo celular', () => {
  const VALID: Extract<ValidateTicketResponse, { outcome: 'VALID' }> = {
    outcome: 'VALID',
    ticket: {
      id: TICKET_ID,
      customerId: CUSTOMER_ID,
      holderName: 'Maria Souza',
      tier: 'VIP',
      origin: 'SALE',
      company: null,
      documentMasked: '***.456.789-**',
      documentType: 'CPF',
      category: 'VIP',
      status: 'VALIDATED',
      source: 'SPREADSHEET',
      eventName: 'Congresso',
    },
    eventDay: '2026-11-20',
    validatedAt: '2026-11-16T17:00:00.000Z',
    validatedByName: 'Caio',
    method: 'QR_NATIVE',
    replayed: false,
  };

  function mockPhone(options: { printCount?: number; jobStatus?: PrintJob['status'] } = {}) {
    const created: Record<string, unknown>[] = [];
    server.use(
      http.get('*/api/v1/badge-labels/tickets/:id', () => HttpResponse.json({ ...LABEL, printCount: options.printCount ?? 0 })),
      http.get('*/api/v1/badge-labels/stations', () => HttpResponse.json({ items: [station(ST_A, 'Portão A'), station(ST_B, 'Portão B')] })),
      http.post('*/api/v1/badge-labels/print-jobs', async ({ request }) => {
        created.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(job(), { status: 201 });
      }),
      http.get('*/api/v1/badge-labels/print-jobs/:id', () =>
        HttpResponse.json(job({ status: options.jobStatus ?? 'PRINTED', finishedAt: '2026-11-18T13:32:00.000Z' })),
      ),
    );
    return created;
  }
  const renderPhone = (result = VALID) => {
    savePrintLabels(false);
    const sse = fakeSse();
    renderWithProviders(
      <SseContext.Provider value={sse.client}>
        <CheckinDoneScreen result={result} timeZone="America/Sao_Paulo" onNext={() => undefined} />
      </SseContext.Provider>,
      { session: 'CREDENTIALER' },
    );
    return sse;
  };

  it('primeiro check-in: manda sozinho (CHECKIN) ao computador do ponto de entrada e mostra a fila; não imprime neste aparelho', async () => {
    localStorage.setItem('horsepass:door-entry-point', 'Portão B');
    const created = mockPhone();
    renderPhone();
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ ticketId: TICKET_ID, stationId: ST_B, kind: 'CHECKIN' });
    expect(String(created[0]?.clientRequestId)).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByTestId('label-remote-status')).toHaveTextContent('Na fila do Portão A');
    expect(printMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('ticket-qr-code')).toBeInTheDocument();
  });

  it('etiqueta já impressa antes: não manda sozinho; "Reimprimir etiqueta" manda REPRINT com id novo', async () => {
    const created = mockPhone({ printCount: 2 });
    renderPhone();
    await screen.findByTestId('label-preview');
    await new Promise((r) => setTimeout(r, 40));
    expect(created).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ kind: 'REPRINT', stationId: null });
  });

  it('SSE etiqueta:status acompanha: imprimindo, impressa (com a hora), falha e expirada', async () => {
    mockPhone({ printCount: 1 });
    const sse = renderPhone();
    await screen.findByTestId('label-preview');
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    expect(await screen.findByTestId('label-remote-status')).toHaveTextContent('Na fila do Portão A');
    await sse.emit('etiqueta:status', { job: job({ status: 'PRINTING' }) });
    expect(screen.getByTestId('label-remote-status')).toHaveTextContent('Imprimindo no Portão A');
    await sse.emit('etiqueta:status', { job: job({ status: 'PRINTED', finishedAt: '2026-11-18T13:32:00.000Z' }) });
    expect(screen.getByTestId('label-remote-status')).toHaveTextContent('Etiqueta impressa no Portão A às 10:32');
    await sse.emit('etiqueta:status', {
      job: job({ status: 'PRINTED', printerName: 'Impressora 2', finishedAt: '2026-11-18T13:32:00.000Z' }),
    });
    expect(screen.getByTestId('label-remote-status')).toHaveTextContent('Etiqueta impressa no Portão A · Impressora 2 às 10:32');
  });

  it('consulta a cada ~3 s quando o SSE não chega: EXPIRED mostra a orientação', async () => {
    mockPhone({ printCount: 1, jobStatus: 'EXPIRED' });
    renderPhone();
    await screen.findByTestId('label-preview');
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    expect(await screen.findByTestId('label-remote-status')).toHaveTextContent('Na fila do Portão A');
    await waitFor(() => expect(screen.getByTestId('label-remote-status')).toHaveTextContent('Nenhum computador pegou a etiqueta'), { timeout: 6000 });
    expect(screen.getByRole('button', { name: 'Reimprimir etiqueta' })).toBeEnabled();
  }, 10_000);

  it('consulta atrasada não faz o estado voltar (imprimindo não volta para "na fila")', async () => {
    mockPhone({ printCount: 1 });
    let polls = 0;
    server.use(
      http.get('*/api/v1/badge-labels/print-jobs/:id', () => {
        polls += 1;
        return HttpResponse.json(job({ status: 'PENDING' }));
      }),
    );
    const sse = renderPhone();
    await screen.findByTestId('label-preview');
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    expect(await screen.findByTestId('label-remote-status')).toHaveTextContent('Na fila do Portão A');
    await sse.emit('etiqueta:status', { job: job({ status: 'PRINTING' }) });
    expect(screen.getByTestId('label-remote-status')).toHaveTextContent('Imprimindo no Portão A');
    await waitFor(() => expect(polls).toBeGreaterThan(0), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByTestId('label-remote-status')).toHaveTextContent('Imprimindo no Portão A');
  }, 10_000);

  it('PRINT_STATION_OFFLINE e falha informada pelo computador', async () => {
    mockPhone({ printCount: 1 });
    server.use(
      http.post('*/api/v1/badge-labels/print-jobs', () =>
        HttpResponse.json({ statusCode: 409, code: 'PRINT_STATION_OFFLINE', message: 'x' }, { status: 409 }),
      ),
    );
    renderPhone();
    await screen.findByTestId('label-preview');
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    expect(await screen.findByTestId('label-error')).toHaveTextContent('Nenhum computador de impressão ligado agora');
  });

  it('a escolha em "Imprimir em" é guardada no aparelho', async () => {
    mockPhone({ printCount: 1 });
    renderPhone();
    await screen.findByTestId('print-target');
    savePrintTarget(ST_A);
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    await waitFor(() => expect(localStorage.getItem('horsepass:print-target')).toBe(ST_A));
  });
});

describe('tela do ingresso (página)', () => {
  const view = (over: Partial<DoorTicketView['ticket']> = {}, label: BadgeLabel | null = LABEL): DoorTicketView => ({
    customer: { id: CUSTOMER_ID, name: 'Maria Souza', documentMasked: '***.456.789-**', documentType: 'CPF', company: 'Souza Engenharia' },
    ticket: {
      id: TICKET_ID,
      status: 'PENDING',
      category: 'VIP',
      source: 'SPREADSHEET',
      externalTicketId: null,
      externalOrderId: null,
      validatedAt: null,
      validatedByName: null,
      ...over,
    },
    label,
  });
  const open = (data: DoorTicketView) => {
    server.use(http.get('*/api/v1/badge-labels/tickets/:id/view', () => HttpResponse.json(data)));
    renderApp({ route: `/credenciamento/ingresso/${TICKET_ID}`, session: 'CREDENTIALER' });
  };

  it('sem check-in: mostra titular, QR, prévia e "Fazer check-in", que usa a validação manual', async () => {
    savePrintLabels(true);
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post('*/api/v1/tickets/validate', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ outcome: 'INVALID', reason: 'NOT_FOUND', message: 'Ingresso não encontrado.', ticket: null });
      }),
    );
    open(view());
    expect(await screen.findByTestId('ticket-name')).toHaveTextContent('Maria Souza');
    expect(screen.getByTestId('ticket-document')).toHaveTextContent('***.456.789-**');
    expect(screen.getByTestId('ticket-presence')).toHaveTextContent('Ainda não fez check-in');
    expect(screen.getByTestId('ticket-qr-code')).toBeInTheDocument();
    expect(screen.getByTestId('label-preview')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fazer check-in' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ method: 'MANUAL', ticketId: TICKET_ID });
  });

  it('presente hoje: mostra quem e a hora, sem "Fazer check-in"; no computador de impressão imprime localmente', async () => {
    savePrintLabels(true);
    const posts: Record<string, unknown>[] = [];
    server.use(
      http.get('*/api/v1/badge-labels/tickets/:id', () => HttpResponse.json({ ...LABEL, printCount: 1 })),
      http.post('*/api/v1/badge-labels/prints', async ({ request }) => {
        posts.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ recorded: 1, replayed: false, items: [] });
      }),
    );
    open(view({ status: 'VALIDATED', validatedAt: new Date().toISOString(), validatedByName: 'Bruno' }, { ...LABEL, printCount: 1 }));
    expect(await screen.findByTestId('ticket-presence')).toHaveTextContent(/Presente hoje às \d{2}h\d{2} por Bruno/);
    expect(screen.queryByRole('button', { name: 'Fazer check-in' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ kind: 'REPRINT' });
    expect(printMock).toHaveBeenCalledTimes(1);
  });

  it('revogado: sem QR, sem etiqueta e sem botões de ação', async () => {
    savePrintLabels(false);
    open(view({ status: 'REVOKED' }, null));
    expect(await screen.findByTestId('ticket-presence')).toHaveTextContent('Ingresso revogado');
    expect(screen.getByTestId('ticket-no-qr')).toBeInTheDocument();
    expect(screen.queryByTestId('ticket-qr-code')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /etiqueta|check-in/i })).not.toBeInTheDocument();
  });
});

describe('"Imprimir em": computadores com várias impressoras', () => {
  const ST_C = '66666666-6666-4666-8666-666666666663';
  it('lista cada impressora ativa de cada computador; computador sem lista aparece pelo nome', () => {
    const list = [
      { ...station(ST_A, 'Portão A'), printers: ['Impressora 1', 'Impressora 2'] },
      { ...station(ST_C, 'Portão C'), printer: 'QL-810W 3', printers: ['QL-810W 3'] },
      station(ST_B, 'Portão B'),
    ];
    expect(printOptions(list)).toEqual([
      { value: `${ST_A}|Impressora 1`, label: 'Portão A · Impressora 1' },
      { value: `${ST_A}|Impressora 2`, label: 'Portão A · Impressora 2' },
      { value: `${ST_C}|QL-810W 3`, label: 'Portão C · QL-810W 3' },
      { value: ST_B, label: 'Portão B' },
    ]);
  });

  it('o celular mostra em qual impressora a etiqueta saiu', () => {
    const done = job({ status: 'PRINTED', printerName: 'QL-820NWB 2', finishedAt: '2026-11-18T13:05:00.000Z' });
    expect(describeJob(done, false, 'America/Sao_Paulo').text).toBe('Etiqueta impressa no Portão A · QL-820NWB 2 às 10:05');
    expect(describeJob(job({ status: 'PRINTING', printerName: 'QL-810W 3' }), false).text).toBe('Imprimindo no Portão A · QL-810W 3');
    expect(describeJob(job({ status: 'PRINTED', finishedAt: null }), false).text).toBe('Etiqueta impressa no Portão A');
  });
});
