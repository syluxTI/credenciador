import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/test/render';
import { API, server } from '@/test/server';

const user = userEvent.setup();
const ID = (n: number) => `71111111-1111-4111-8111-1111111111${String(n).padStart(2, '0')}`;
const NOW = '2026-11-20T15:00:00.000Z';

const item = (n: number, over: Record<string, unknown> = {}) => ({
  orderId: ID(n),
  orderNumber: 4800 + n,
  orderStatus: 'PAID',
  stage: 'READY',
  customerName: `Cliente ${n}`,
  sellerDisplayName: 'Mariana C.',
  totalCents: 1_200_000,
  products: [{ id: ID(90), name: 'Vanguard', logoKey: null, logoUrl: null, logoLightUrl: null }],
  companyLegalName: `Empresa ${n} Ltda`,
  representativeName: `Representante ${n}`,
  includesPartner: false,
  closedAt: NOW,
  formSubmittedAt: NOW,
  paidAt: NOW,
  contractSignedAt: null,
  ...over,
});

const counts = { AWAITING_FORM: 3, AWAITING_PAYMENT: 2, READY: 4, SIGNED: 1 };
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 25, totalPages: 1, counts });

describe('Contratos', () => {
  it('abas com contador, filtro por etapa e busca pedem os parâmetros certos', async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      http.get(`*${API}/contracts`, ({ request }) => {
        const params = new URL(request.url).searchParams;
        seen.push(params);
        return HttpResponse.json(page([item(1)]));
      }),
    );
    renderApp({ route: '/painel/contratos', session: 'ADMIN' });
    expect(await screen.findByRole('heading', { name: 'Contratos' })).toBeInTheDocument();
    expect(await screen.findByText('Empresa 1 Ltda')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Todos\s*10/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Aguardando formulário\s*3/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Pronto para contrato\s*4/ })).toBeInTheDocument();
    expect(seen[0]?.get('stage')).toBeNull();

    await user.click(screen.getByRole('tab', { name: /Pronto para contrato/ }));
    await waitFor(() => expect(seen.at(-1)?.get('stage')).toBe('READY'));

    await user.type(screen.getByRole('searchbox'), 'Empresa 1');
    await waitFor(() => expect(seen.at(-1)?.get('q')).toBe('Empresa 1'));
    expect(seen.at(-1)?.get('stage')).toBe('READY');
  });

  it('mostra empresa, formulário pendente e etapa; a linha leva ao pedido', async () => {
    server.use(
      http.get(`*${API}/contracts`, () =>
        HttpResponse.json(
          page([
            item(1),
            item(2, { stage: 'AWAITING_FORM', companyLegalName: null, representativeName: null, formSubmittedAt: null, paidAt: null }),
          ]),
        ),
      ),
      http.get(`*${API}/orders/${ID(1)}`, () => new HttpResponse(null, { status: 404 })),
    );
    renderApp({ route: '/painel/contratos', session: 'ADMIN' });
    const row = (await screen.findByText('Empresa 1 Ltda')).closest('tr, [role="button"]') as HTMLElement;
    expect(within(row).getByText('Pronto para contrato')).toBeInTheDocument();
    expect(within(row).getByText('Assina: Representante 1')).toBeInTheDocument();
    expect(screen.getAllByText('Formulário pendente').length).toBeGreaterThan(0);
    await user.click(within(row).getByText('Pedido 4801'));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Contratos' })).not.toBeInTheDocument());
  });

  it('lista vazia e erro com nova tentativa', async () => {
    let calls = 0;
    server.use(
      http.get(`*${API}/contracts`, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Falhou' }, { status: 500 })
          : HttpResponse.json(page([]));
      }),
    );
    renderApp({ route: '/painel/contratos', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: /tentar novamente/i }));
    expect(await screen.findByText('Nenhum pedido fechado ainda')).toBeInTheDocument();
  });

  it('exportar baixa o CSV de dados de contrato', async () => {
    server.use(http.get(`*${API}/contracts`, () => HttpResponse.json(page([item(1)]))));
    const clicked: string[] = [];
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute('href') ?? '');
    });
    renderApp({ route: '/painel/contratos', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Exportar dados de contrato' }));
    expect(clicked).toEqual(['/api/v1/reports/export/contract-data?period=ALL']);
    spy.mockRestore();
  });

  it('só o admin acessa', async () => {
    let called = false;
    server.use(http.get(`*${API}/contracts`, () => ((called = true), HttpResponse.json(page([])))));
    renderApp({ route: '/painel/contratos', session: 'LEADER' });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Contratos' })).not.toBeInTheDocument());
    expect(called).toBe(false);
  });
});
