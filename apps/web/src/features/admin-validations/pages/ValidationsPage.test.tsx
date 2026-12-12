import type { ValidationListResponse } from '@credenciador/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';
import { dayBoundaryIso } from '../period';

const item = {
  id: '55555555-5555-4555-8555-555555555551',
  outcome: 'APPROVED',
  method: 'QR_NATIVE',
  createdAt: '2026-12-05T13:00:00.000Z',
  eventDay: '2026-11-20',
  entryPoint: 'Portão A',
  ticket: { id: '66666666-6666-4666-8666-666666666661', category: 'VIP' },
  customer: { id: '33333333-3333-4333-8333-333333333331', name: 'Maria Souza', documentMasked: '***.456.789-**', documentType: 'CPF' },
  validatedBy: { id: '44444444-4444-4444-8444-444444444441', name: 'Carla Porta' },
} as const;

const page = (items: ValidationListResponse['items']): ValidationListResponse => ({
  items,
  page: 1,
  pageSize: 20,
  total: items.length,
  totalPages: 1,
});

describe('ValidationsPage', () => {
  it('lista o histórico e envia o filtro de resultado à API', async () => {
    const urls: URL[] = [];
    server.use(
      http.get('*/api/v1/users', () =>
        HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0, totalPages: 1 }),
      ),
      http.get('*/api/v1/validations', ({ request }) => {
        urls.push(new URL(request.url));
        return HttpResponse.json(page([item]));
      }),
    );
    renderApp({ route: '/painel/credenciamentos', session: 'ADMIN' });
    expect((await screen.findAllByText('Maria Souza')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('***.456.789-**').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('combobox', { name: 'Resultado' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Já fez check-in hoje' }));
    await waitFor(() => expect(urls.some((u) => u.searchParams.get('outcome') === 'DUPLICATE')).toBe(true));
  });

  it('sem registros mostra estado vazio', async () => {
    server.use(
      http.get('*/api/v1/users', () => HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0, totalPages: 1 })),
      http.get('*/api/v1/validations', () => HttpResponse.json(page([]))),
    );
    renderApp({ route: '/painel/credenciamentos', session: 'ADMIN' });
    expect(await screen.findByText('Nenhum credenciamento registrado')).toBeInTheDocument();
  });
});

describe('Ocorrências', () => {
  it('alterna para as ocorrências e lista a pessoa fora da base', async () => {
    server.use(
      http.get('*/api/v1/users', () => HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0, totalPages: 1 })),
      http.get('*/api/v1/validations', () => HttpResponse.json(page([]))),
      http.get('*/api/v1/checkin/incidents', () =>
        HttpResponse.json({
          items: [
            {
              id: '77777777-7777-4777-8777-777777777771',
              kind: 'NOT_IN_BASE',
              eventDay: '2026-11-20',
              ticketId: null,
              customer: null,
              personName: 'Fulano de Tal',
              note: null,
              entryPoint: 'Portão B',
              reportedBy: { id: '44444444-4444-4444-8444-444444444441', displayName: 'Carla' },
              createdAt: '2026-11-20T17:00:00.000Z',
            },
          ],
          page: 1,
          pageSize: 20,
          total: 1,
          totalPages: 1,
        }),
      ),
    );
    renderApp({ route: '/painel/credenciamentos', session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('radio', { name: 'Ocorrências' }));
    expect((await screen.findAllByText('Fulano de Tal')).length).toBeGreaterThan(0);
  });
});

describe('dayBoundaryIso', () => {
  it('converte o dia do fuso do evento em instantes UTC', () => {
    expect(dayBoundaryIso('2026-11-10', 'America/Sao_Paulo', 'start')).toBe('2026-11-10T03:00:00.000Z');
    expect(dayBoundaryIso('2026-11-10', 'America/Sao_Paulo', 'end')).toBe('2026-11-11T02:59:59.999Z');
    expect(dayBoundaryIso('', 'America/Sao_Paulo', 'start')).toBeUndefined();
  });
});
