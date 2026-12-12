import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, server } from '@/test/server';

const user = userEvent.setup();
const CUSTOMER_ID = '33333333-3333-4333-8333-333333333331';
const iso = '2026-11-01T12:00:00.000Z';

const listItem = (over: Record<string, unknown> = {}) => ({
  id: CUSTOMER_ID,
  name: 'Maria Souza',
  nameMissing: false,
  documentMasked: '***.456.789-**',
  documentType: 'CPF',
  email: 'maria@example.com',
  phone: null,
  company: 'Souza Engenharia',
  needsReview: false,
  ticketCount: 2,
  validatedCount: 1,
  pendingCount: 1,
  revokedCount: 0,
  createdAt: iso,
  ...over,
});

const detail = {
  id: CUSTOMER_ID,
  name: 'Maria Souza',
  nameMissing: false,
  documentMasked: '***.456.789-**',
  documentType: 'CPF',
  email: 'maria@example.com',
  phone: null,
  phoneOriginal: null,
  company: 'Souza Engenharia',
  jobTitle: null,
  revenueRange: null,
  employeeCount: null,
  companyDocument: null,
  needsReview: false,
  reviewReason: null,
  enrichedAt: null,
  tickets: [],
  validations: [],
  createdAt: iso,
  updatedAt: iso,
};

describe('Participantes (administração)', () => {
  it('lista, busca com debounce e filtra por situação', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(`*${API}/customers`, ({ request }) => {
        const url = new URL(request.url);
        seen.push(url.searchParams);
        const items = url.searchParams.get('search')
          ? [listItem({ name: 'Nome não informado', nameMissing: true })]
          : [listItem()];
        return HttpResponse.json({ items, page: 1, pageSize: 20, total: items.length, totalPages: 1 });
      }),
    );
    renderApp({ route: '/painel/participantes', session: 'ADMIN' });
    expect(await screen.findByText('Maria Souza')).toBeInTheDocument();
    expect(screen.getByText('***.456.789-**')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: 'Buscar participantes' }), '529');
    expect(await screen.findByText('Nome não informado')).toBeInTheDocument();
    expect(seen.at(-1)?.get('search')).toBe('529');
    // o debounce evita uma requisição por tecla
    expect(seen.filter((p) => p.get('search') !== null).length).toBe(1);

    await user.click(screen.getByRole('combobox', { name: 'Situação do ingresso' }));
    await user.click(await screen.findByRole('option', { name: 'Credenciado' }));
    await waitFor(() => expect(seen.at(-1)?.get('ticketStatus')).toBe('VALIDATED'));
  });

  it('mostra estado vazio e erro com nova tentativa', async () => {
    let fail = true;
    server.use(
      http.get(`*${API}/customers`, () =>
        fail
          ? HttpResponse.json({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'x' }, { status: 500 })
          : HttpResponse.json({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 1 }),
      ),
    );
    renderApp({ route: '/painel/participantes', session: 'ADMIN' });
    const retry = await screen.findByRole('button', { name: /Tentar novamente/ });
    fail = false;
    await user.click(retry);
    expect(await screen.findByText('Ainda não há participantes')).toBeInTheDocument();
  });

  it('revela o documento só depois da confirmação', async () => {
    let revealCalls = 0;
    server.use(
      http.get(`*${API}/customers/${CUSTOMER_ID}`, () => HttpResponse.json(detail)),
      http.post(`*${API}/customers/${CUSTOMER_ID}/reveal-document`, () => {
        revealCalls += 1;
        return HttpResponse.json({ document: '529.982.247-25', documentType: 'CPF' });
      }),
    );
    renderApp({ route: `/painel/participantes/${CUSTOMER_ID}`, session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Revelar documento' }));
    expect(revealCalls).toBe(0);
    expect(screen.getByText('Revelar documento completo?')).toBeInTheDocument();
    const dialog = screen.getByRole('alertdialog');
    await user.click(
      Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Revelar documento')!,
    );
    expect(await screen.findByText('529.982.247-25')).toBeInTheDocument();
    expect(revealCalls).toBe(1);
  });

  it('filtra pela importação indicada na URL e permite remover o filtro', async () => {
    const IMPORT_ID = '44444444-4444-4444-8444-444444444441';
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(`*${API}/customers`, ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json({ items: [listItem()], page: 1, pageSize: 20, total: 1, totalPages: 1 });
      }),
    );
    renderApp({ route: `/painel/participantes?importId=${IMPORT_ID}`, session: 'ADMIN' });
    expect(await screen.findByText('Maria Souza')).toBeInTheDocument();
    expect(seen[0]?.get('importId')).toBe(IMPORT_ID);
    await user.click(screen.getByRole('button', { name: 'Remover filtro' }));
    await waitFor(() => expect(seen.at(-1)?.get('importId')).toBeNull());
  });

  it('cadastro para revisar: "Marcar como revisado" envia needsReview=false', async () => {
    let body: unknown = null;
    server.use(
      http.get(`*${API}/customers/${CUSTOMER_ID}`, () =>
        HttpResponse.json(body ? detail : { ...detail, needsReview: true, reviewReason: 'Cruzado por nome' }),
      ),
      http.patch(`*${API}/customers/${CUSTOMER_ID}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(detail);
      }),
    );
    renderApp({ route: `/painel/participantes/${CUSTOMER_ID}`, session: 'ADMIN' });
    expect(await screen.findByText('Cadastro para revisar')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Marcar como revisado' }));
    await waitFor(() => expect(body).toEqual({ needsReview: false }));
    await waitFor(() => expect(screen.queryByText('Cadastro para revisar')).not.toBeInTheDocument());
  });

  it('mostra empresa e perfil do participante', async () => {
    server.use(http.get(`*${API}/customers/${CUSTOMER_ID}`, () => HttpResponse.json(detail)));
    renderApp({ route: `/painel/participantes/${CUSTOMER_ID}`, session: 'ADMIN' });
    expect(await screen.findByText('Empresa e perfil')).toBeInTheDocument();
    expect(screen.getByText('Souza Engenharia')).toBeInTheDocument();
  });
});
