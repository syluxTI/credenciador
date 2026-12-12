import type { CheckinSummary, CustomerSearchResponse, ValidateTicketResponse } from '@credenciador/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventFixture, sessionFixture } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { errorBody, server } from '@/test/server';
import type { QrReader } from './components/qr-scanner/detector';
import DoorSearchPage from './pages/DoorSearchPage';
import ScannerPage from './pages/ScannerPage';

const TICKET = {
  id: '33333333-3333-4333-8333-333333333331',
  customerId: '44444444-4444-4444-8444-444444444441',
  holderName: 'Maria Souza',
  tier: 'VIP' as const,
  origin: 'SALE' as const,
  company: 'Souza Engenharia',
  documentMasked: '***.456.789-**',
  documentType: 'CPF' as const,
  category: 'VIP',
  status: 'VALIDATED' as const,
  source: 'SPREADSHEET' as const,
  eventName: 'Congresso de Teste',
};

const VALID: ValidateTicketResponse = {
  outcome: 'VALID',
  ticket: TICKET,
  eventDay: '2026-11-20',
  validatedAt: '2026-11-16T17:00:00.000Z',
  validatedByName: 'Caio Credenciador',
  method: 'QR_NATIVE',
  replayed: false,
};

interface Captured {
  body: Record<string, unknown>;
}

/** Instala o handler de validação respondendo com `responder` e guarda cada corpo recebido. */
function mockValidate(responder: (body: Record<string, unknown>, count: number) => ValidateTicketResponse): Captured[] {
  const calls: Captured[] = [];
  server.use(
    http.post('*/api/v1/tickets/validate', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      calls.push({ body });
      return HttpResponse.json(responder(body, calls.length));
    }),
  );
  return calls;
}

/** Leitor falso: devolve, a cada quadro, o próximo texto da fila (ou repete o fixo). */
function fakeReader(queue: string[], repeat?: string): () => Promise<QrReader> {
  return () =>
    Promise.resolve({
      engine: 'wasm',
      detect: () => {
        const next = queue.shift();
        if (next) return Promise.resolve([next]);
        return Promise.resolve(repeat ? [repeat] : []);
      },
    });
}

beforeAll(() => {
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 });
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
  HTMLMediaElement.prototype.pause = vi.fn();
});

beforeEach(() => {
  const track = {
    stop: vi.fn(),
    getCapabilities: () => ({}),
    getSettings: () => ({ deviceId: 'cam-1' }),
    addEventListener: vi.fn(),
  };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(() => Promise.resolve(stream)), enumerateDevices: vi.fn(() => Promise.resolve([])) },
  });
});

const SUMMARY: CheckinSummary = {
  event: { id: eventFixture.id, name: eventFixture.name, venue: null, startsAt: null, endsAt: null, timezone: 'America/Sao_Paulo', days: ['2026-11-20', '2026-11-21'] },
  eventDay: '2026-11-20',
  presentToday: 1284,
  expected: 3000,
  myCheckinsToday: 17,
  recent: [],
  generatedAt: '2026-11-20T17:05:00.000Z',
};

beforeEach(() => {
  server.use(http.get('*/api/v1/checkin/summary', () => HttpResponse.json(SUMMARY)));
});

afterEach(() => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

function renderScan(reader: () => Promise<QrReader>) {
  return renderWithProviders(<ScannerPage createReader={reader} />, { session: 'CREDENTIALER' });
}

describe('ScannerPage: leitura e resultado', () => {
  it('QR válido: verifica no servidor e mostra "Check-in feito" em tela cheia; "Próximo" volta ao leitor', async () => {
    const calls = mockValidate(() => VALID);
    renderScan(fakeReader(['CRD1:ABC']));
    expect(await screen.findByTestId('result-time')).toHaveTextContent(/Check-in feito às \d{2}h\d{2}/);
    expect(screen.getByTestId('result-name')).toHaveTextContent('Maria Souza');
    expect(screen.getByTestId('result-detail')).toHaveTextContent('VIP · Souza Engenharia');
    expect(screen.getByText(/Maria agora aparece como ativo/)).toBeInTheDocument();
    expect(screen.getByTestId('result-screen')).toHaveAttribute('aria-live', 'assertive');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toMatchObject({ method: 'QR', payload: 'CRD1:ABC' });
    expect(typeof calls[0]?.body.requestId).toBe('string');

    await userEvent.click(screen.getByRole('button', { name: 'Próximo' }));
    await waitFor(() => expect(screen.queryByTestId('result-screen')).not.toBeInTheDocument());
    expect(screen.getByTestId('last-entry')).toHaveTextContent('Último: Maria Souza · VIP');
  });

  it('já utilizado: mostra a primeira validação e não oferece validar de novo', async () => {
    mockValidate(() => ({
      outcome: 'ALREADY_USED',
      ticket: TICKET,
      eventDay: '2026-11-20',
      firstValidatedAt: '2026-11-16T16:00:00.000Z',
      firstValidatedByName: 'Bruno Credenciador',
      firstValidationMethod: 'MANUAL_SEARCH',
      validatedByYou: false,
      secondsSinceFirstValidation: 3600,
    }));
    renderScan(fakeReader(['CRD1:ABC']));
    expect(await screen.findByText('JÁ FEZ CHECK-IN HOJE')).toBeInTheDocument();
    expect(screen.getByTestId('result-first')).toHaveTextContent('por Bruno Credenciador');
    expect(screen.getByTestId('result-screen')).toHaveAttribute('data-tone', 'used');
    expect(screen.queryByRole('button', { name: /fazer check-in/i })).not.toBeInTheDocument();
  });

  it('inválido: mostra a mensagem do motivo', async () => {
    mockValidate(() => ({ outcome: 'INVALID', reason: 'WRONG_EVENT', message: 'Este ingresso pertence a outro evento.', ticket: null }));
    renderScan(fakeReader(['CRD1:ZZZ']));
    expect(await screen.findByText('INGRESSO INVÁLIDO')).toBeInTheDocument();
    expect(screen.getByTestId('result-message')).toHaveTextContent('outro evento');
    expect(screen.getByTestId('result-screen')).toHaveAttribute('data-tone', 'invalid');
  });

  it('QR externo: abre a folha de conferência e CONFIRMAR reenvia com confirm=true e novo requestId', async () => {
    const calls = mockValidate((body) =>
      body.confirm === true ? VALID : { outcome: 'NEEDS_CONFIRMATION', ticket: { ...TICKET, status: 'PENDING' }, source: 'EXTERNAL_QR' },
    );
    renderScan(fakeReader(['EDZ-123']));
    const sheet = await screen.findByTestId('confirm-holder');
    expect(sheet).toHaveTextContent('Maria Souza');
    expect(sheet).toHaveTextContent('***.456.789-**');
    await userEvent.click(screen.getByRole('button', { name: 'CONFIRMAR CREDENCIAMENTO' }));
    expect(await screen.findByTestId('result-time')).toBeInTheDocument();
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).toMatchObject({ method: 'QR', payload: 'EDZ-123', confirm: true });
    expect(calls[1]?.body.requestId).not.toBe(calls[0]?.body.requestId);
  });

  it('sem conexão: não valida, não chama o servidor e explica', async () => {
    const calls = mockValidate(() => VALID);
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    renderScan(fakeReader(['CRD1:ABC']));
    expect(await screen.findByText('NÃO VERIFICADO')).toBeInTheDocument();
    expect(screen.getByTestId('result-message')).toHaveTextContent(/sem conexão/i);
    expect(calls).toHaveLength(0);
  });

  it('QR mantido na frente da câmera após o VÁLIDO gera UMA chamada; nova leitura depois de afastar mostra JÁ UTILIZADO', async () => {
    // relógio controlado: cada quadro decodificado avança 400 ms simulados (o QR fica vários segundos na frente da lente)
    let clock = Date.now();
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    let present = true;
    const reader = () =>
      Promise.resolve<QrReader>({
        engine: 'wasm',
        detect: () => {
          clock += 400;
          return Promise.resolve(present ? ['CRD1:MESMO'] : []);
        },
      });
    try {
      const calls = mockValidate((_body, count) =>
        count === 1
          ? VALID
          : {
              outcome: 'ALREADY_USED',
              ticket: TICKET,
              eventDay: '2026-11-20',
      firstValidatedAt: '2026-11-16T17:00:00.000Z',
              firstValidatedByName: 'Caio Credenciador',
              firstValidationMethod: 'QR_NATIVE',
              validatedByYou: true,
              secondsSinceFirstValidation: 60,
            },
      );
      renderScan(reader);
      await screen.findByTestId('result-time');
      await userEvent.click(screen.getByRole('button', { name: 'Próximo' }));
      await waitFor(() => expect(screen.queryByTestId('result-screen')).not.toBeInTheDocument());
      await new Promise((resolve) => setTimeout(resolve, 1500)); // ~15 quadros = 6 s simulados com o QR ainda ali
      expect(screen.queryByTestId('result-screen')).not.toBeInTheDocument();
      expect(calls).toHaveLength(1);

      present = false; // o cliente se afasta
      await new Promise((resolve) => setTimeout(resolve, 600));
      present = true; // e o mesmo QR volta: é uma NOVA leitura
      expect(await screen.findByText('JÁ FEZ CHECK-IN HOJE')).toBeInTheDocument();
      expect(calls).toHaveLength(2);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('401 durante a validação: abre a folha de reautenticação sem navegar e reenvia com o MESMO requestId', async () => {
    const ids: string[] = [];
    server.use(
      http.post('*/api/v1/tickets/validate', async ({ request }) => {
        ids.push(((await request.json()) as { requestId: string }).requestId);
        if (ids.length === 1) {
          return HttpResponse.json(errorBody(401, 'UNAUTHENTICATED', 'Sessão expirada.'), { status: 401 });
        }
        return HttpResponse.json(VALID);
      }),
      http.post('*/api/v1/auth/login', () => HttpResponse.json(sessionFixture('CREDENTIALER'))),
    );
    const { router } = renderScan(fakeReader(['CRD1:ABC']));
    expect(await screen.findByRole('dialog', { name: 'Entre de novo' })).toBeInTheDocument();
    expect(router.state.location.pathname).not.toBe('/entrar');
    await userEvent.type(screen.getByLabelText('CPF, WhatsApp ou e-mail'), 'caio@exemplo.com.br');
    await userEvent.type(screen.getByLabelText('Senha'), 'SenhaForte#2026');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar e continuar' }));
    expect(await screen.findByTestId('result-time')).toBeInTheDocument();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  it('429: NÃO VERIFICADO com contagem regressiva e "Tentar de novo" desabilitado até o prazo', async () => {
    server.use(
      http.post('*/api/v1/tickets/validate', () =>
        HttpResponse.json(errorBody(429, 'RATE_LIMITED', 'Muitas tentativas.', { retryAfterSeconds: 30 }), { status: 429 }),
      ),
    );
    renderScan(fakeReader(['CRD1:ABC']));
    expect(await screen.findByText('NÃO VERIFICADO')).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: /Tentar de novo em \d+ s/ });
    expect(retry).toBeDisabled();
  });

  it('timeout real (6 s): 3 tentativas com o MESMO requestId e texto que não afirma "nada foi registrado"', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      const ids: string[] = [];
      server.use(
        http.post('*/api/v1/tickets/validate', async ({ request }) => {
          ids.push(((await request.json()) as { requestId: string }).requestId);
          return new Promise<Response>(() => undefined); // nunca responde
        }),
      );
      renderScan(fakeReader(['CRD1:ABC']));
      await vi.waitFor(() => expect(ids).toHaveLength(1));
      for (let attempt = 2; attempt <= 3; attempt += 1) {
        await vi.advanceTimersByTimeAsync(6100);
        await vi.waitFor(() => expect(ids).toHaveLength(attempt));
      }
      await vi.advanceTimersByTimeAsync(6100);
      expect(await screen.findByText('NÃO VERIFICADO')).toBeInTheDocument();
      expect(new Set(ids).size).toBe(1);
      const message = screen.getByTestId('result-message');
      expect(message).toHaveTextContent(/não foi possível confirmar o resultado/i);
      expect(message).not.toHaveTextContent(/nada foi registrado/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sessão expirando (< 60 min): mostra a faixa com "Entrar de novo"', async () => {
    const session = { ...sessionFixture('CREDENTIALER'), expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() };
    renderWithProviders(<ScannerPage createReader={fakeReader([])} />, { session });
    expect(await screen.findByText(/Sua sessão expira em \d+ min/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entrar de novo' }));
    expect(await screen.findByRole('dialog', { name: 'Entre de novo' })).toBeInTheDocument();
  });

  it('leitor aberto mantém a tela ligada (wake lock) e solta ao sair', async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve({ release }));
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    try {
      const view = renderScan(fakeReader([]));
      await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));
      view.unmount();
      await waitFor(() => expect(release).toHaveBeenCalled());
    } finally {
      Reflect.deleteProperty(navigator, 'wakeLock');
    }
  });

  it('erro de rede: tenta de novo com o MESMO requestId e, esgotado, mostra NÃO VERIFICADO com "Tentar de novo"', async () => {
    const bodies: string[] = [];
    server.use(
      http.post('*/api/v1/tickets/validate', async ({ request }) => {
        bodies.push(((await request.json()) as { requestId: string }).requestId);
        return HttpResponse.json(errorBody(503, 'INTERNAL_ERROR', 'Indisponível'), { status: 503 });
      }),
    );
    renderScan(fakeReader(['CRD1:ABC']));
    expect(await screen.findByText('NÃO VERIFICADO', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(bodies).toHaveLength(3);
    expect(new Set(bodies).size).toBe(1);
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });

  it('botão "Computador de impressão" abre o modo host (/credenciamento/impressao)', async () => {
    const { router } = renderScan(fakeReader([]));
    await userEvent.click(await screen.findByRole('button', { name: 'Computador de impressão' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/credenciamento/impressao'));
  });

  it('botão "Listar clientes" na tela da câmera abre a lista de clientes do credenciamento', async () => {
    const { router } = renderScan(fakeReader([]));
    expect(await screen.findByRole('button', { name: 'Buscar por nome ou CPF' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Listar clientes' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/credenciamento/clientes'));
  });

  it('digitar código: envia method CODE', async () => {
    const calls = mockValidate(() => ({ ...VALID, method: 'SHORT_CODE' }));
    renderScan(fakeReader([]));
    await userEvent.click(await screen.findByRole('button', { name: 'Digitar o código do ingresso' }));
    const input = await screen.findByLabelText('Código do ingresso');
    await userEvent.type(input, 'abcde12345');
    expect(input).toHaveValue('ABCDE-12345');
    await userEvent.click(screen.getByRole('button', { name: 'Validar código' }));
    expect(await screen.findByTestId('result-time')).toBeInTheDocument();
    expect(calls[0]?.body).toMatchObject({ method: 'CODE', code: 'ABCDE-12345' });
  });
});

const SEARCH: CustomerSearchResponse = {
  truncated: false,
  items: [
    {
      id: '44444444-4444-4444-8444-444444444441',
      name: 'Maria Souza',
      documentMasked: '***.456.789-**',
      documentType: 'CPF',
      company: 'Souza Engenharia',
      tickets: [
        {
          id: TICKET.id,
          status: 'PENDING',
          category: 'VIP',
          source: 'SPREADSHEET',
          externalTicketId: null,
          externalOrderId: null,
          validatedAt: null,
          validatedByName: null,
        },
      ],
    },
  ],
};

describe('DoorSearchPage', () => {
  it('busca, abre o painel e CONFIRMAR CREDENCIAMENTO envia MANUAL e mostra o resultado', async () => {
    const terms: string[] = [];
    server.use(
      http.get('*/api/v1/customers/search', ({ request }) => {
        terms.push(new URL(request.url).searchParams.get('q') ?? '');
        return HttpResponse.json(SEARCH);
      }),
    );
    const calls = mockValidate(() => ({ ...VALID, method: 'MANUAL_SEARCH' }));
    renderWithProviders(<DoorSearchPage />, { session: 'CREDENTIALER' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar participante' }), 'maria');
    const row = await screen.findByRole('button', { name: /Maria Souza/ });
    expect(row).toHaveTextContent('***.456.789-**');
    expect(terms.at(-1)).toBe('maria');
    await userEvent.click(row);
    const panel = await screen.findByTestId('customer-panel');
    await userEvent.click(within(panel).getByRole('button', { name: 'Fazer check-in' }));
    expect(await screen.findByTestId('result-time')).toBeInTheDocument();
    expect(calls[0]?.body).toMatchObject({ method: 'MANUAL', ticketId: TICKET.id });
  });

  it('sem resultados: estado vazio com orientação', async () => {
    server.use(http.get('*/api/v1/customers/search', () => HttpResponse.json({ items: [], truncated: false })));
    renderWithProviders(<DoorSearchPage />, { session: 'CREDENTIALER' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar participante' }), 'ninguem');
    expect(await screen.findByText('Ninguém encontrado')).toBeInTheDocument();
  });

  it('presente hoje: mostra quem e quando, sem botão de check-in', async () => {
    const present: CustomerSearchResponse = {
      truncated: false,
      items: [
        {
          ...SEARCH.items[0]!,
          tickets: [{ ...SEARCH.items[0]!.tickets[0]!, status: 'VALIDATED', validatedAt: '2026-11-20T17:03:00.000Z', validatedByName: 'Bruno Credenciador' }],
        },
      ],
    };
    server.use(http.get('*/api/v1/customers/search', () => HttpResponse.json(present)));
    renderWithProviders(<DoorSearchPage />, { session: 'CREDENTIALER' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar participante' }), 'maria');
    await userEvent.click(await screen.findByRole('button', { name: /Maria Souza/ }));
    const panel = await screen.findByTestId('customer-panel');
    expect(panel).toHaveTextContent('Presente hoje');
    expect(panel).toHaveTextContent('por Bruno Credenciador');
    expect(within(panel).queryByRole('button', { name: 'Fazer check-in' })).not.toBeInTheDocument();
  });

  it('fora da base: registra a ocorrência com o nome informado', async () => {
    server.use(http.get('*/api/v1/customers/search', () => HttpResponse.json({ items: [], truncated: false })));
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post('*/api/v1/checkin/incidents', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(
          {
            id: '77777777-7777-4777-8777-777777777771',
            kind: 'NOT_IN_BASE',
            eventDay: '2026-11-20',
            ticketId: null,
            customer: null,
            personName: 'Fulano Teste',
            note: null,
            entryPoint: null,
            reportedBy: { id: '22222222-2222-4222-8222-222222222222', displayName: 'Caio' },
            createdAt: '2026-11-20T17:00:00.000Z',
          },
          { status: 201 },
        );
      }),
    );
    renderWithProviders(<DoorSearchPage />, { session: 'CREDENTIALER' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar participante' }), 'fulano teste');
    await userEvent.click(await screen.findByRole('button', { name: /Registrar pessoa fora da base/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Fora da base' });
    expect(within(dialog).getByLabelText(/Nome da pessoa/)).toHaveValue('fulano teste');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Registrar ocorrência' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ kind: 'NOT_IN_BASE', personName: 'fulano teste' });
  });
});

describe('CheckinOk: corrigir dados', () => {
  it('envia só o que mudou e mostra o cadastro corrigido na própria tela', async () => {
    mockValidate(() => VALID);
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post('*/api/v1/checkin/corrections', async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({
          customerId: TICKET.customerId,
          name: 'Maria Souza Lima',
          company: 'Souza Engenharia',
          jobTitle: null,
          incidentId: '77777777-7777-4777-8777-777777777772',
        });
      }),
    );
    renderScan(fakeReader(['CRD1:ABC']));
    await userEvent.click(await screen.findByRole('button', { name: 'Corrigir dados' }));
    const dialog = await screen.findByRole('dialog', { name: 'Corrigir dados' });
    const name = await within(dialog).findByLabelText('Nome');
    await userEvent.clear(name);
    await userEvent.type(name, 'Maria Souza Lima');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar correção' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ ticketId: TICKET.id, name: 'Maria Souza Lima' });
    await waitFor(() => expect(screen.getByTestId('result-name')).toHaveTextContent('Maria Souza Lima'));
  });
});

describe('Scanner: resumo da porta', () => {
  it('mostra o ponto de entrada e "presentes de esperados"', async () => {
    renderScan(fakeReader([]));
    await waitFor(() => expect(screen.getByTestId('door-subtitle')).toHaveTextContent('1.284 de 3.000 presentes'));
  });
});
