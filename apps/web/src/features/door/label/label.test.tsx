import type { BadgeLabel, ValidateTicketResponse } from '@credenciador/shared';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import { CheckinDoneScreen } from '../components/CheckinDoneScreen';
import { ValidationResultScreen } from '../components/ValidationResultScreen';
import { BadgeLabelView } from './BadgeLabelView';
import { fitName, fitNameText, nameVariants } from './fit-name';
import { LabelPrinterStatus } from './LabelPrinterStatus';
import { defaultPrintLabels, loadPrintLabels, resetPrintLabelsForTests, savePrintLabels } from './label-config';
import { clearPrintDialog, usePrintDialogAt } from './host-station';
import type * as PrintModule from './print';
import { printLabels } from './print';

const printMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('./print', () => ({ printLabels: printMock }));

const TICKET_ID = '33333333-3333-4333-8333-333333333331';
type Valid = Extract<ValidateTicketResponse, { outcome: 'VALID' }>;
const VALID: Valid = {
  outcome: 'VALID',
  ticket: {
    id: TICKET_ID,
    customerId: '44444444-4444-4444-8444-444444444441',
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
const LABEL: BadgeLabel = {
  ticketId: TICKET_ID,
  customerId: VALID.ticket.customerId,
  name: 'Maria Souza',
  tier: 'VIP',
  category: 'VIP',
  qrPayload: 'CRD1:abc123',
  printCount: 0,
  lastPrintedAt: null,
};

function mockApi(label: BadgeLabel, options: { failGet?: boolean; failPost?: boolean } = {}) {
  const posts: Record<string, unknown>[] = [];
  server.use(
    http.get('*/api/v1/badge-labels/tickets/:id', () =>
      options.failGet ? HttpResponse.json({}, { status: 500 }) : HttpResponse.json(label),
    ),
    http.post('*/api/v1/badge-labels/prints', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      posts.push(body);
      if (options.failPost) return HttpResponse.json({}, { status: 500 });
      return HttpResponse.json({ recorded: 1, replayed: false, items: [] });
    }),
  );
  return posts;
}

const renderDone = (result: Valid = VALID) =>
  renderWithProviders(<CheckinDoneScreen result={result} timeZone="America/Sao_Paulo" onNext={() => undefined} />, {
    session: 'CREDENTIALER',
  });

beforeEach(() => {
  localStorage.clear();
  resetPrintLabelsForTests();
  printMock.mockClear();
  printMock.mockImplementation(() => Promise.resolve());
});

describe('BadgeLabelView', () => {
  it('nome em maiúsculas, linha do tier, QR presente e nenhum dado pessoal', () => {
    const { container } = render(
      <BadgeLabelView name="  Abel Luis Vieira dos Santos " tier="VIP" category="Geral" qrPayload="CRD1:abc123" />,
    );
    expect(screen.getByTestId('badge-label-name')).toHaveTextContent('ABEL LUIS VIEIRA DOS SANTOS');
    expect(screen.getByTestId('badge-label-tier')).toHaveTextContent('VIP');
    expect(container.querySelector('[data-testid="badge-label-qr"] svg')).not.toBeNull();
    expect(container.textContent).not.toMatch(/CRD1|\d{3}\.\d{3}\.\d{3}|@/);
  });

  it('sem tier usa a categoria; sem nenhum dos dois não mostra a linha', () => {
    const { rerender } = render(<BadgeLabelView name="Ana" tier={null} category="Imprensa" qrPayload="CRD1:x" />);
    expect(screen.getByTestId('badge-label-tier')).toHaveTextContent('IMPRENSA');
    rerender(<BadgeLabelView name="Ana" tier={null} category={null} qrPayload="CRD1:x" />);
    expect(screen.queryByTestId('badge-label-tier')).not.toBeInTheDocument();
  });
});

describe('fitName (nome em até 3 linhas)', () => {
  /** Simula um nome que ocupa `linesAt(pt)` linhas; o quadro de 24 mm comporta ~90 px. */
  const fake = (linesAt: (pt: number) => number) => {
    const text = { style: { fontSize: '' }, getBoundingClientRect: () => ({ height: 0 }) as DOMRect };
    const pt = () => Number.parseFloat(text.style.fontSize);
    text.getBoundingClientRect = () => ({ height: linesAt(pt()) * ((pt() * 1.12 * 96) / 72) }) as DOMRect;
    const box = {
      clientHeight: 90,
      get scrollHeight() {
        return Math.max(90, linesAt(pt()) * ((pt() * 1.12 * 96) / 72));
      },
    };
    return { box, text };
  };

  it('nome curto fica em 13 pt', () => {
    const { box, text } = fake(() => 1);
    expect(fitName(box, text)).toBe(13);
    expect(text.style.fontSize).toBe('13pt');
  });

  it('nome longo diminui até caber em 3 linhas', () => {
    const { box, text } = fake((pt) => (pt > 10 ? 4 : 3));
    expect(fitName(box, text)).toBe(10);
  });

  it('nunca passa de 6,5 pt', () => {
    const { box, text } = fake(() => 9);
    expect(fitName(box, text)).toBe(6.5);
    expect(text.style.fontSize).toBe('6.5pt');
  });
});

describe('nomes que não cabem em 3 linhas nem a 6,5 pt', () => {
  const LONG = 'Maria Aparecida dos Santos Oliveira Pereira de Albuquerque Cavalcanti';

  it('abrevia os nomes do meio (do último para o primeiro) e por fim deixa primeiro + último', () => {
    expect(nameVariants('Ana Lima')).toEqual(['ANA LIMA']);
    expect(nameVariants(LONG)).toEqual([
      'MARIA APARECIDA DOS SANTOS OLIVEIRA PEREIRA DE ALBUQUERQUE CAVALCANTI',
      'MARIA APARECIDA SANTOS OLIVEIRA PEREIRA ALBUQUERQUE CAVALCANTI',
      'MARIA APARECIDA SANTOS OLIVEIRA PEREIRA A. CAVALCANTI',
      'MARIA APARECIDA SANTOS OLIVEIRA P. A. CAVALCANTI',
      'MARIA APARECIDA SANTOS O. P. A. CAVALCANTI',
      'MARIA APARECIDA S. O. P. A. CAVALCANTI',
      'MARIA A. S. O. P. A. CAVALCANTI',
      'MARIA CAVALCANTI',
    ]);
  });

  /** Linhas que o texto ocupa: ~18 letras por linha a 6,5 pt e ~9 a 13 pt (proporcional ao tamanho). */
  const measured = () => {
    const text = { textContent: '' as string | null, style: { fontSize: '' }, getBoundingClientRect: () => ({ height: 0 }) as DOMRect };
    const pt = () => Number.parseFloat(text.style.fontSize);
    const lines = () => Math.ceil((text.textContent ?? '').length / ((18 * 6.5) / pt()));
    text.getBoundingClientRect = () => ({ height: lines() * ((pt() * 1.12 * 96) / 72) }) as DOMRect;
    const box = { clientHeight: 90, get scrollHeight() { return Math.max(90, lines() * ((pt() * 1.12 * 96) / 72)); } };
    return { box, text };
  };

  it('nome que cabe fica completo; nome enorme é abreviado só o necessário para caber em 3 linhas', () => {
    const short = measured();
    expect(fitNameText(short.box, short.text, 'Thiago Silva Andrade').text).toBe('THIAGO SILVA ANDRADE');
    const long = measured();
    const result = fitNameText(long.box, long.text, LONG);
    expect(result.text).not.toBe(LONG.toUpperCase());
    expect(result.text.startsWith('MARIA ') && result.text.endsWith(' CAVALCANTI')).toBe(true);
    expect(Math.ceil(result.text.length / ((18 * 6.5) / result.pt))).toBeLessThanOrEqual(3);
    expect(long.text.textContent).toBe(result.text);
  });
});

describe('printLabels (impressão de verdade, sem mock do módulo)', () => {
  const real = () => vi.importActual<typeof PrintModule>('./print');
  const area = () => document.getElementById('badge-print-area');
  const pageStyle = () => document.getElementById('badge-print-style');
  const OTHER = { ...LABEL, ticketId: '55555555-5555-4555-8555-555555555555', name: 'João Lima' };

  beforeEach(() => {
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve() } });
    return () => vi.unstubAllGlobals();
  });

  it('Chrome do computador: @page 90 x 29 mm só durante a impressão, uma etiqueta por página e limpeza no afterprint', async () => {
    const { printLabels: printReal } = await real();
    const print = vi.fn(() => {
      expect(document.querySelectorAll('#badge-print-area .badge-label')).toHaveLength(2);
      expect(pageStyle()?.textContent).toMatch(/@page\s*{\s*size:\s*90mm 29mm;\s*margin:\s*0;?\s*}/);
      window.dispatchEvent(new Event('afterprint'));
    });
    vi.stubGlobal('print', print);
    expect(pageStyle()).toBeNull();
    await printReal([LABEL, OTHER]);
    expect(print).toHaveBeenCalledTimes(1);
    expect(area()).toBeNull();
    expect(pageStyle()).toBeNull();
    expect(printLabels).toBe(printMock);
  });

  it('navegador em que print() não bloqueia: a área fica até o afterprint', async () => {
    const { printLabels: printReal } = await real();
    vi.stubGlobal('print', vi.fn());
    await printReal([LABEL]);
    expect(area()).not.toBeNull();
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(area()).toBeNull();
    expect(pageStyle()).toBeNull();
  });

  it('duas impressões ao mesmo tempo saem uma de cada vez, cada uma com a sua etiqueta', async () => {
    const { printLabels: printReal } = await real();
    const seen: string[][] = [];
    vi.stubGlobal(
      'print',
      vi.fn(() => {
        seen.push([...document.querySelectorAll('[data-testid="badge-label-name"]')].map((el) => el.textContent ?? ''));
        window.dispatchEvent(new Event('afterprint'));
      }),
    );
    await Promise.all([printReal([LABEL]), printReal([OTHER])]);
    expect(seen).toEqual([['MARIA SOUZA'], ['JOÃO LIMA']]);
    expect(area()).toBeNull();
  });

  it('print() que demora (janela de impressão pedindo confirmação) avisa a tela do host; rápido (kiosk) não', async () => {
    const { printLabels: printReal } = await real();
    const { result } = renderHook(() => usePrintDialogAt());
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('print', vi.fn(() => { now += 200; window.dispatchEvent(new Event('afterprint')); }));
    await printReal([LABEL]);
    expect(result.current).toBeNull();
    vi.stubGlobal('print', vi.fn(() => { now += 4000; window.dispatchEvent(new Event('afterprint')); }));
    await printReal([LABEL]);
    await waitFor(() => expect(result.current).not.toBeNull());
    act(() => clearPrintDialog());
    vi.mocked(performance.now).mockRestore();
  });

  it('falha no print(): limpa a área e a próxima impressão funciona', async () => {
    const { printLabels: printReal } = await real();
    vi.stubGlobal(
      'print',
      vi.fn(() => {
        throw new Error('sem impressora');
      }),
    );
    await expect(printReal([LABEL])).rejects.toThrow('sem impressora');
    expect(area()).toBeNull();
    const ok = vi.fn(() => window.dispatchEvent(new Event('afterprint')));
    vi.stubGlobal('print', ok);
    await printReal([LABEL]);
    expect(ok).toHaveBeenCalledTimes(1);
  });
});

describe('configuração por aparelho', () => {
  it('a escolha salva vale sobre o padrão', () => {
    savePrintLabels(true);
    expect(localStorage.getItem('horsepass:print-labels')).toBe('on');
    expect(loadPrintLabels()).toBe(true);
  });

  it('padrão desligado em todo aparelho, inclusive computador de tela larga com mouse (admin/credenciador)', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) => ({ matches: true, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }) as MediaQueryList,
    );
    localStorage.removeItem('horsepass:print-labels');
    resetPrintLabelsForTests();
    expect(defaultPrintLabels()).toBe(false);
    expect(loadPrintLabels()).toBe(false);
    matchMedia.mockRestore();
  });

  it('localStorage indisponível: não quebra e cai no padrão', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    expect(loadPrintLabels()).toBe(defaultPrintLabels());
    expect(() => savePrintLabels(true)).not.toThrow();
    getItem.mockRestore();
    setItem.mockRestore();
  });
});

describe('check-in com etiqueta', () => {
  it('ligado: busca, imprime e registra CHECKIN com uuid', async () => {
    savePrintLabels(true);
    const posts = mockApi(LABEL);
    renderDone();
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(printMock).toHaveBeenCalledTimes(1);
    expect(posts[0]).toMatchObject({ kind: 'CHECKIN', ticketIds: [TICKET_ID] });
    expect(String(posts[0]?.clientRequestId)).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText(/Etiqueta enviada às \d{2}h\d{2}/)).toBeInTheDocument();
    expect(screen.getByTestId('label-last')).toHaveTextContent(/Etiqueta enviada às/);
  });

  it('desligado (celular): não imprime neste aparelho, mostra a tela do ingresso e manda ao computador do portão', async () => {
    savePrintLabels(false);
    const posts = mockApi(LABEL);
    server.use(
      http.get('*/api/v1/badge-labels/stations', () => HttpResponse.json({ items: [] })),
      http.post('*/api/v1/badge-labels/print-jobs', () => HttpResponse.json({ statusCode: 409, code: 'PRINT_STATION_OFFLINE', message: 'x' }, { status: 409 })),
    );
    renderDone();
    expect(await screen.findByTestId('label-error')).toHaveTextContent('Nenhum computador de impressão ligado agora');
    expect(screen.getByTestId('ticket-qr-code')).toBeInTheDocument();
    expect(printMock).not.toHaveBeenCalled();
    expect(posts).toHaveLength(0);
  });

  it('leitura repetida (replayed): não imprime sozinho', async () => {
    savePrintLabels(true);
    const posts = mockApi(LABEL);
    renderDone({ ...VALID, replayed: true });
    await new Promise((r) => setTimeout(r, 30));
    expect(printMock).not.toHaveBeenCalled();
    expect(posts).toHaveLength(0);
  });

  it('já impressa (ex.: lote): não imprime e avisa', async () => {
    savePrintLabels(true);
    const posts = mockApi({ ...LABEL, printCount: 1, lastPrintedAt: '2026-11-15T12:00:00.000Z' });
    renderDone();
    expect(await screen.findByTestId('label-already')).toHaveTextContent(/Etiqueta já impressa em/);
    expect(printMock).not.toHaveBeenCalled();
    expect(posts).toHaveLength(0);
  });

  it('Reimprimir registra REPRINT', async () => {
    savePrintLabels(true);
    const posts = mockApi({ ...LABEL, printCount: 1, lastPrintedAt: '2026-11-15T12:00:00.000Z' });
    renderDone();
    await screen.findByTestId('label-already');
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ kind: 'REPRINT', ticketIds: [TICKET_ID] });
    expect(printMock).toHaveBeenCalledTimes(1);
  });

  it('corrigir o nome atualiza a prévia da etiqueta e pede a reimpressão', async () => {
    savePrintLabels(true);
    let current: BadgeLabel = { ...LABEL };
    const posts: Record<string, unknown>[] = [];
    server.use(
      http.get('*/api/v1/badge-labels/tickets/:id', () => HttpResponse.json(current)),
      http.post('*/api/v1/badge-labels/prints', async ({ request }) => {
        posts.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ recorded: 1, replayed: false, items: [] });
      }),
      http.post('*/api/v1/checkin/corrections', () => {
        current = { ...LABEL, name: 'Mariana Souza', printCount: 1, lastPrintedAt: '2026-11-17T12:00:00.000Z' };
        return HttpResponse.json({
          customerId: LABEL.customerId,
          name: 'Mariana Souza',
          company: null,
          jobTitle: null,
          incidentId: '0193a5b4-7c1e-7f3a-9d2b-4e5f6a7b8c9e',
        });
      }),
    );
    renderDone();
    await waitFor(() => expect(posts).toHaveLength(1)); // impressão automática do check-in
    expect(screen.getByTestId('badge-label-name')).toHaveTextContent('MARIA SOUZA');
    await userEvent.click(screen.getByRole('button', { name: 'Corrigir dados' }));
    const nome = await screen.findByLabelText(/^Nome/);
    await userEvent.clear(nome);
    await userEvent.type(nome, 'Mariana Souza');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar correção' }));
    await waitFor(() => expect(screen.getByTestId('badge-label-name')).toHaveTextContent('MARIANA SOUZA'));
    expect(screen.getByTestId('label-name-changed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reimprimir etiqueta' }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toMatchObject({ kind: 'REPRINT' });
    expect(screen.queryByTestId('label-name-changed')).not.toBeInTheDocument();
  });

  it('erro ao buscar: mostra mensagem e o próximo check-in continua disponível', async () => {
    savePrintLabels(true);
    mockApi(LABEL, { failGet: true });
    renderDone();
    expect(await screen.findByTestId('label-error')).toHaveTextContent(/Não foi possível buscar/);
    expect(screen.getByRole('button', { name: 'Próximo' })).toBeEnabled();
    expect(printMock).not.toHaveBeenCalled();
  });

  it('erro ao registrar: avisa que enviou mas não registrou', async () => {
    savePrintLabels(true);
    mockApi(LABEL, { failPost: true });
    renderDone();
    expect(await screen.findByTestId('label-error')).toHaveTextContent(/registro da impressão falhou/);
    expect(screen.getByRole('button', { name: 'Próximo' })).toBeEnabled();
  });
  it('StrictMode: imprime e registra uma vez só', async () => {
    savePrintLabels(true);
    const posts = mockApi(LABEL);
    renderWithProviders(
      <StrictMode>
        <CheckinDoneScreen result={VALID} timeZone="America/Sao_Paulo" onNext={() => undefined} />
      </StrictMode>,
      { session: 'CREDENTIALER' },
    );
    await screen.findByText(/Etiqueta enviada às \d{2}h\d{2}/);
    await new Promise((r) => setTimeout(r, 30));
    expect(printMock).toHaveBeenCalledTimes(1);
    expect(posts).toHaveLength(1);
  });

  it('falha ao imprimir: não registra, avisa e o próximo check-in continua disponível', async () => {
    savePrintLabels(true);
    printMock.mockImplementation(() => Promise.reject(new Error('sem impressora')));
    const posts = mockApi(LABEL);
    renderDone();
    expect(await screen.findByTestId('label-error')).toHaveTextContent(/enviar a etiqueta para a impressora/);
    expect(posts).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Próximo' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Reimprimir etiqueta' })).toBeEnabled();
  });

  it('já fez check-in hoje: oferece "Ver ingresso e imprimir", que leva à tela do ingresso', async () => {
    const phase = {
      kind: 'result' as const,
      result: {
        outcome: 'ALREADY_USED' as const,
        ticket: VALID.ticket,
        eventDay: '2026-11-20',
        firstValidatedAt: '2026-11-16T16:00:00.000Z',
        firstValidatedByName: 'Bruno',
        firstValidationMethod: 'QR_NATIVE' as const,
        validatedByYou: false,
        secondsSinceFirstValidation: 3600,
      },
    };
    const { router } = renderWithProviders(
      <ValidationResultScreen phase={phase} timeZone="America/Sao_Paulo" onNext={() => undefined} onRetry={() => undefined} />,
      { session: 'CREDENTIALER' },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ver ingresso e imprimir' }));
    expect(router.state.location.pathname).toBe(`/credenciamento/ingresso/${TICKET_ID}`);
    // Já na tela do ingresso (check-in pela própria página): o botão some, não fica um botão que não leva a nada.
    expect(screen.queryByRole('button', { name: 'Ver ingresso e imprimir' })).not.toBeInTheDocument();
  });
});

describe('configuração da impressora no portão', () => {
  it('etiqueta de teste imprime sem registrar nada e o passo a passo do Windows mostra o atalho do Chrome', async () => {
    savePrintLabels(true);
    const posts: unknown[] = [];
    server.use(http.post('*/api/v1/badge-labels/prints', async ({ request }) => (posts.push(await request.json()), HttpResponse.json({}))));
    renderWithProviders(<LabelPrinterStatus />, { session: 'CREDENTIALER' });
    await userEvent.click(screen.getByRole('button', { name: 'Imprimir etiqueta de teste' }));
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
    expect(printMock).toHaveBeenCalledWith([expect.objectContaining({ qrPayload: 'MIRANTE-TESTE-DE-IMPRESSAO' })]);
    expect(await screen.findByTestId('label-last')).toHaveTextContent('Etiqueta de teste enviada');
    expect(posts).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Como configurar no Windows' }));
    expect(await screen.findByTestId('kiosk-flags')).toHaveTextContent(`--kiosk-printing --app=${window.location.origin}/credenciamento`);
    expect(screen.getByTestId('windows-setup')).toHaveTextContent('DK-11201');
  });

  it('com a impressão desligada não oferece a etiqueta de teste', () => {
    savePrintLabels(false);
    renderWithProviders(<LabelPrinterStatus />, { session: 'CREDENTIALER' });
    expect(screen.queryByRole('button', { name: 'Imprimir etiqueta de teste' })).not.toBeInTheDocument();
  });
});
