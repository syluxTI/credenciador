import type { WhatsappCompose } from '@credenciador/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';

const CUSTOMER = '0197a000-0000-7000-8000-00000000000a';
const T1 = '0197a000-0000-7000-8000-0000000000e1';
const T2 = '0197a000-0000-7000-8000-0000000000e2';
const NOW = '2026-11-20T18:00:00.000Z';

const compose = (over: Partial<WhatsappCompose> = {}): WhatsappCompose => ({
  recipient: { customerId: CUSTOMER, name: 'Rafael Monteiro', firstName: 'Rafael', phone: '5561998123344' },
  orderId: null,
  templates: [
    {
      id: T1, name: 'Apresentação', suggestion: 'NO_ORDER', whenLabel: 'Sugerido agora', isLocked: false, isSuggested: true,
      renderedText: 'Oi, Rafael! Aqui é Mariana.', missingVariables: [], waUrl: 'https://wa.me/5561998123344?text=x',
    },
    {
      id: T2, name: 'Link do formulário', suggestion: 'ORDER_CLOSED', whenLabel: 'Pedido fechado', isLocked: true, isSuggested: false,
      renderedText: 'Preencha: {link_formulario}', missingVariables: ['link_formulario'], waUrl: 'https://wa.me/5561998123344?text=y',
    },
  ],
  lastContact: null,
  ...over,
});

afterEach(() => vi.restoreAllMocks());

describe('WhatsApp por modelo', () => {
  it('seleciona o sugerido, abre o wa.me com o texto editado e registra o envio', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    let contact: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/participants/${CUSTOMER}/whatsapp`, () => HttpResponse.json(compose())),
      http.post(`*${API}/whatsapp-contacts`, async ({ request }) => {
        contact = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: T1, createdAt: NOW }, { status: 201 });
      }),
    );
    renderApp({ route: `/clientes/${CUSTOMER}/whatsapp`, session: 'SELLER' });
    expect(await screen.findByRole('heading', { name: 'Mensagem' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/Para Rafael · \(61\) 99812-3344/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Apresentação/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Apresentação/ })).toHaveTextContent('Sugerido agora');
    const text = screen.getByRole('textbox', { name: 'Texto da mensagem' });
    expect(text).toHaveValue('Oi, Rafael! Aqui é Mariana.');
    await userEvent.type(text, ' Tudo bem?');
    await userEvent.click(screen.getByRole('button', { name: 'Abrir no WhatsApp' }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(String(open.mock.calls[0]?.[0])).toBe(`https://wa.me/5561998123344?text=${encodeURIComponent('Oi, Rafael! Aqui é Mariana. Tudo bem?')}`);
    await waitFor(() => expect(contact).toEqual({ customerId: CUSTOMER, templateId: T1, orderId: null }));
  });

  it('modelo travado não é editável e, com variável sem valor, o envio fica bloqueado', async () => {
    server.use(http.get(`*${API}/participants/${CUSTOMER}/whatsapp`, () => HttpResponse.json(compose())));
    renderApp({ route: `/clientes/${CUSTOMER}/whatsapp`, session: 'SELLER' });
    await userEvent.click(await screen.findByRole('radio', { name: /Link do formulário/, }, { timeout: 5000 }));
    expect(screen.queryByRole('textbox', { name: 'Texto da mensagem' })).not.toBeInTheDocument();
    expect(screen.getByTestId('preview')).toHaveTextContent('Preencha: {link_formulario}');
    expect(screen.getByText(/Faltam dados para preencher: \{link_formulario\}/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir no WhatsApp' })).toBeDisabled();
  });

  it('sem WhatsApp válido pede o número e bloqueia o envio', async () => {
    server.use(
      http.get(`*${API}/participants/${CUSTOMER}/whatsapp`, () =>
        HttpResponse.json(compose({ recipient: { customerId: CUSTOMER, name: 'Rafael Monteiro', firstName: 'Rafael', phone: null } })),
      ),
    );
    renderApp({ route: `/clientes/${CUSTOMER}/whatsapp`, session: 'SELLER' });
    expect(await screen.findByText(/não tem WhatsApp válido/, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Informar número' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir no WhatsApp' })).toBeDisabled();
  });

  it('erro ao carregar oferece nova tentativa', async () => {
    server.use(http.get(`*${API}/participants/${CUSTOMER}/whatsapp`, () => HttpResponse.json(errorBody(500, 'INTERNAL_ERROR', 'x'), { status: 500 })));
    renderApp({ route: `/clientes/${CUSTOMER}/whatsapp`, session: 'SELLER' });
    expect(await screen.findByRole('button', { name: 'Tentar novamente' }, { timeout: 5000 })).toBeInTheDocument();
  });
});
