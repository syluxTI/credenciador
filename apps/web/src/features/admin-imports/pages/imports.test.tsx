import type { Import, ImportListResponse, ImportRowListResponse } from '@credenciador/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody, API } from '@/test/server';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';
import { TEST_EVENT_ID } from '@/test/fixtures';

const ID = '22222222-2222-4222-8222-222222222222';
const USER = { id: '33333333-3333-4333-8333-333333333333', name: 'Ana Admin' };

const column = (index: number, header: string, samples: string[], extra: Partial<Import['columns'][number]> = {}) => ({
  index,
  header,
  samples,
  filledCount: samples.length,
  distinctValues: null,
  suggestedField: null,
  ...extra,
});

function importFixture(overrides: Partial<Import> = {}): Import {
  return {
    id: ID,
    eventId: TEST_EVENT_ID,
    fileName: 'participantes.csv',
    fileType: 'CSV',
    fileSizeBytes: 1200,
    source: 'SPREADSHEET',
    mode: 'TICKETS',
    status: 'UPLOADED',
    totalRows: 100,
    analysis: null,
    result: null,
    uploadedBy: USER,
    createdAt: '2026-11-16T12:00:00.000Z',
    startedAt: null,
    finishedAt: null,
    sheetName: null,
    sheetNames: [],
    columns: [
      column(0, 'Nome', ['Maria Souza'], { suggestedField: 'name' }),
      column(1, 'CPF', ['390.533.447-05'], { suggestedField: 'document' }),
      column(2, 'Status', ['Pago', 'Cancelado', 'Talvez'], {
        suggestedField: 'authorization',
        distinctValues: [
          { value: 'Pago', count: 90, suggestion: 'AUTHORIZED' },
          { value: 'Cancelado', count: 8, suggestion: 'REVOKED' },
          { value: 'Talvez', count: 2, suggestion: null },
        ],
      }),
    ],
    suggestedMapping: { document: 1, name: 0, email: null, phone: null, orderId: null, externalTicketId: null, externalQrId: null, category: null, authorization: 2, origin: null, company: null, jobTitle: null, revenueRange: null, employeeCount: null, companyDocument: null },
    mapping: null,
    options: null,
    progress: { processed: 0, total: 0 },
    duplicateOfImportId: null,
    errorMessage: null,
    ...overrides,
  };
}

const analysis = {
  matchedByDocument: 0, matchedByEmail: 0, matchedByName: 0, notMatched: 0,
  newCustomers: 70, newTickets: 90, updates: 5, unchanged: 3, duplicatesInFile: 2, invalid: 0,
  rowsWithWarnings: 4, withoutProof: 10, revocations: 0, restorations: 0, holderChanges: 0, errorCount: 0, warningCount: 4,
};
const result = {
  createdCustomers: 70, updatedCustomers: 2, createdTickets: 90, updatedTickets: 5, revokedTickets: 0,
  restoredTickets: 0, transferredTickets: 0, enrichedCustomers: 0, skippedRows: 5, failedRows: 0,
};

const rows: ImportRowListResponse = {
  items: [
    {
      id: '44444444-4444-4444-8444-444444444441',
      rowNumber: 2,
      raw: ['Maria Souza', '***.533.447-**', 'Pago'],
      data: { name: 'Maria Souza', documentMasked: '***.533.447-**', documentType: 'CPF', email: null, phone: null, orderId: null, externalTicketId: null, externalQrId: null, category: null, authorization: 'AUTHORIZED', origin: null, company: null, jobTitle: null, revenueRange: null, employeeCount: null, companyDocument: null },
      analysis: 'NEW',
      result: null,
      issues: [{ field: 'email', code: 'EMAIL_INVALID', severity: 'WARNING', message: 'E-mail inválido: o campo foi ignorado.' }],
    },
  ],
  page: 1, pageSize: 20, total: 1, totalPages: 1,
};

async function fileInput(): Promise<HTMLInputElement> {
  await waitFor(() => expect(document.querySelector('input[type=file]')).not.toBeNull());
  return document.querySelector('input[type=file]') as HTMLInputElement;
}

describe('Importação de planilhas', () => {
  it('assistente completo: envio, sugestões, classificação, análise, confirmação, progresso e resumo', async () => {
    let current: Import = importFixture();
    let polls = 0;
    let mappingBody: { mapping: Record<string, number | null>; options: { authorizationValues: Record<string, string> } } | null = null;
    server.use(
      http.post(`*${API}/imports`, () => HttpResponse.json(current, { status: 201 })),
      http.get(`*${API}/imports/${ID}`, () => {
        if (current.status === 'PROCESSING') {
          polls += 1;
          if (polls >= 2) current = importFixture({ ...current, status: 'COMPLETED', result, finishedAt: '2026-11-16T12:05:00.000Z', progress: { processed: 100, total: 100 } });
        }
        return HttpResponse.json(current);
      }),
      http.put(`*${API}/imports/${ID}/mapping`, async ({ request }) => {
        mappingBody = (await request.json()) as typeof mappingBody;
        current = importFixture({ status: 'VALIDATED', analysis, mapping: { document: 1 }, options: null });
        return HttpResponse.json(current);
      }),
      http.get(`*${API}/imports/${ID}/rows`, () => HttpResponse.json(rows)),
      http.post(`*${API}/imports/${ID}/confirm`, () => {
        current = importFixture({ ...current, status: 'PROCESSING', progress: { processed: 40, total: 100 } });
        return HttpResponse.json(current, { status: 202 });
      }),
    );

    renderApp({ route: '/painel/importacoes/nova', session: 'ADMIN' });
    await userEvent.upload(await fileInput(), new File(['Nome;CPF;Status'], 'participantes.csv', { type: 'text/csv' }));

    // Mapeamento: sugestões marcadas como detectadas automaticamente
    expect(await screen.findByText('Colunas da planilha')).toBeInTheDocument();
    expect(screen.getAllByText('detectado automaticamente').length).toBeGreaterThanOrEqual(3);

    // Classificação da situação
    const list = screen.getByRole('list', { name: 'Valores da situação' });
    expect(within(list).getByText('Cancelado')).toBeInTheDocument();
    expect(screen.getByText(/1 valor\(es\) sem classificação/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: /Classificar “Talvez”/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Não autorizado' }));
    await userEvent.click(screen.getByRole('button', { name: 'Analisar planilha' }));

    await waitFor(() => expect(mappingBody).not.toBeNull());
    expect(mappingBody!.mapping).toMatchObject({ document: 1, name: 0, authorization: 2 });
    expect(mappingBody!.options.authorizationValues).toEqual({ pago: 'AUTHORIZED', cancelado: 'REVOKED', talvez: 'REVOKED' });

    // Revisão: cartões-resumo e prévia com ocorrências
    expect(await screen.findByRole('list', { name: 'Resumo da análise' })).toHaveTextContent('Novos clientes');
    expect(await screen.findByText(/E-mail inválido: o campo foi ignorado/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Baixar relatório CSV/ })).toHaveAttribute('href', `/api/v1/imports/${ID}/report.csv`);

    // Confirmação com os números
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar importação' }));
    const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
    expect(dialog).toHaveTextContent('70 novo(s) cliente(s)');
    expect(dialog).toHaveTextContent('90 novo(s) ingresso(s)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirmar e importar' }));

    // Progresso ao vivo e resumo final
    expect(await screen.findByText(/40 de 100 linhas processadas/)).toBeInTheDocument();
    expect(await screen.findByText('Importação concluída', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(document.body).toHaveTextContent(/Clientes criados\s*70/);
    expect(screen.getByRole('link', { name: 'Ver clientes da importação' })).toHaveAttribute('href', `/painel/ingressos?aba=participantes&importId=${ID}`);
    expect(screen.getByRole('link', { name: 'Ver ingressos da importação' })).toBeInTheDocument();
  }, 15000);

  it('mostra o erro do arquivo recusado e permite tentar de novo', async () => {
    server.use(
      http.post(`*${API}/imports`, () =>
        HttpResponse.json(errorBody(422, 'IMPORT_FILE_INVALID', 'Formato não suportado. Salve como .xlsx ou .csv.'), { status: 422 }),
      ),
    );
    renderApp({ route: '/painel/importacoes/nova', session: 'ADMIN' });
    await userEvent.upload(await fileInput(), new File(['x'], 'lista.csv', { type: 'text/csv' }));
    expect(await screen.findByText('Não foi possível ler o arquivo')).toBeInTheDocument();
    expect(screen.getByText(/Salve como \.xlsx ou \.csv/)).toBeInTheDocument();
  });

  it('lista importações com estado vazio e abre uma existente no passo da situação', async () => {
    server.use(
      http.get(`*${API}/imports`, () => HttpResponse.json({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 1 } satisfies ImportListResponse)),
    );
    const { unmount } = renderApp({ route: '/painel/importacoes', session: 'ADMIN' });
    expect(await screen.findByText('Nenhuma importação ainda')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Nova importação/ }).length).toBeGreaterThan(0);
    unmount();

    server.use(
      http.get(`*${API}/imports/${ID}`, () => HttpResponse.json(importFixture({ status: 'FAILED', errorMessage: 'A importação foi interrompida por um erro inesperado.' }))),
      http.get(`*${API}/imports/${ID}/rows`, () => HttpResponse.json(rows)),
    );
    renderApp({ route: `/painel/importacoes/${ID}`, session: 'ADMIN' });
    expect(await screen.findByText('A importação foi interrompida')).toBeInTheDocument();
  });

  it('erro ao carregar a lista oferece "Tentar novamente"', async () => {
    server.use(http.get(`*${API}/imports`, () => HttpResponse.json(errorBody(500, 'INTERNAL_ERROR', 'Falha'), { status: 500 })));
    renderApp({ route: '/painel/importacoes', session: 'ADMIN' });
    expect(await screen.findByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  });

  it('modo complementar: escolhe o tipo, exige ao menos um campo de cruzamento e envia o modo no mapeamento', async () => {
    let body: { mapping: Record<string, number | null>; options: { mode: string; source: string; createMissing: boolean } } | null = null;
    let current = importFixture({
      fileName: 'typeform.csv',
      columns: [
        { index: 0, header: 'Nome', samples: ['Maria Souza'], filledCount: 1, distinctValues: null, suggestedField: 'name' },
        { index: 1, header: 'Empresa', samples: ['Empresa Teste'], filledCount: 1, distinctValues: null, suggestedField: 'company' },
      ],
      suggestedMapping: { name: 0, company: 1, document: null, email: null, phone: null, orderId: null, externalTicketId: null, externalQrId: null, category: null, authorization: null, origin: null, jobTitle: null, revenueRange: null, employeeCount: null, companyDocument: null },
    });
    server.use(
      http.get(`*${API}/imports/${ID}`, () => HttpResponse.json(current)),
      http.put(`*${API}/imports/${ID}/mapping`, async ({ request }) => {
        body = (await request.json()) as typeof body;
        current = importFixture({ mode: 'ENRICH', status: 'VALIDATED', analysis: { ...analysis, matchedByName: 1, notMatched: 2 }, mapping: { name: 0 }, options: null });
        return HttpResponse.json(current);
      }),
      http.get(`*${API}/imports/${ID}/rows`, () => HttpResponse.json(rows)),
    );
    renderApp({ route: `/painel/importacoes/${ID}`, session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('radio', { name: 'Complementar (Typeform)' }));
    expect(screen.queryByText('Situação de autorização')).not.toBeInTheDocument();
    expect(screen.queryByText('Número do pedido')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Analisar planilha' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.options).toMatchObject({ mode: 'ENRICH', source: 'TYPEFORM', createMissing: false });
    expect(body!.mapping).toMatchObject({ name: 0, company: 1, document: null });
    expect(await screen.findByRole('list', { name: 'Resumo da análise' })).toHaveTextContent('Cruzados por nome');
    expect(screen.getByRole('list', { name: 'Resumo da análise' })).toHaveTextContent('Sem correspondência');
  });
});
