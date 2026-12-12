import type { MessageTemplate, WhatsappCompose } from '@credenciador/shared';
import { screen, waitFor, within } from '@testing-library/react';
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

const template = (over: Partial<MessageTemplate> = {}): MessageTemplate => ({
  id: T1, name: 'Apresentação', body: 'Oi, {primeiro_nome}!', suggestion: 'NO_ORDER', isLocked: false, isActive: true, sortOrder: 1, updatedAt: NOW, ...over,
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

describe('Modelos de mensagem (painel)', () => {
  it('lista, recusa variável desconhecida, mostra a prévia e cria o modelo', async () => {
    const items = [template(), template({ id: T2, name: 'Proposta', isLocked: true, suggestion: null, sortOrder: 2 })];
    let created: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/message-templates`, () => HttpResponse.json({ items })),
      http.post(`*${API}/message-templates`, async ({ request }) => {
        created = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(template({ id: '0197a000-0000-7000-8000-0000000000e3', name: 'Novo' }), { status: 201 });
      }),
    );
    renderApp({ route: '/painel/mensagens', session: 'ADMIN' });
    expect(await screen.findByText('Apresentação', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Travado')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Novo modelo' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Nome do modelo'), 'Novo');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Texto' }), 'Oi, {{nome_inventado}');
    expect(within(dialog).getByText(/Variável desconhecida/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Criar modelo' })).toBeDisabled();

    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Texto' }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Texto' }), 'Oi, {{primeiro_nome}!');
    expect(within(dialog).getByTestId('template-preview')).toHaveTextContent('Oi, Maria!');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar modelo' }));
    await waitFor(() => expect(created).toMatchObject({ name: 'Novo', body: 'Oi, {primeiro_nome}!', suggestion: null, isLocked: false, isActive: true }));
  });

  it('só o administrador acessa a tela de modelos', async () => {
    renderApp({ route: '/painel/mensagens', session: 'SELLER' });
    await waitFor(() => expect(screen.queryByText('Mensagens do WhatsApp')).not.toBeInTheDocument());
  });
});
