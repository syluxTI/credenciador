import type { AssistantState } from '@credenciador/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';

const user = userEvent.setup();

const state = (over: Partial<AssistantState> = {}): AssistantState => ({
  available: true,
  unavailableMessage: null,
  messages: [],
  suggestions: ['Onde fica o caixa?', 'Horário do pitch'],
  ...over,
});
const msg = (id: string, role: 'USER' | 'ASSISTANT', content: string) => ({
  id: `dddddddd-dddd-4ddd-8ddd-dddddddddd0${id}`,
  role,
  content,
  createdAt: '2026-11-20T15:00:00.000Z',
});

describe('Atena', () => {
  it('pergunta por sugestão, mostra a pergunta na hora e a resposta', async () => {
    let asked: unknown = null;
    let current = state();
    server.use(
      http.get(`*${API}/atena`, () => HttpResponse.json(current)),
      http.post(`*${API}/atena/messages`, async ({ request }) => {
        asked = await request.json();
        const answer = { question: msg('1', 'USER', 'Onde fica o caixa?'), answer: msg('2', 'ASSISTANT', 'No lounge, perto da entrada.') };
        current = state({ messages: [answer.question, answer.answer] });
        return HttpResponse.json(answer);
      }),
    );
    renderApp({ route: '/atena', session: 'SELLER' });
    await user.click(await screen.findByRole('button', { name: 'Onde fica o caixa?' }));
    await waitFor(() => expect(asked).toEqual({ question: 'Onde fica o caixa?' }));
    expect(await screen.findByText('No lounge, perto da entrada.')).toBeInTheDocument();
  });

  it('digita e envia pelo campo; devolve o texto quando dá erro', async () => {
    server.use(
      http.get(`*${API}/atena`, () => HttpResponse.json(state())),
      http.post(`*${API}/atena/messages`, () =>
        HttpResponse.json(errorBody(429, 'RATE_LIMITED', 'Muitas perguntas seguidas.'), { status: 429 }),
      ),
    );
    renderApp({ route: '/atena', session: 'SELLER' });
    const input = await screen.findByLabelText('Pergunta para a Atena');
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, 'Qual o horário?');
    await user.click(screen.getByRole('button', { name: 'Enviar pergunta' }));
    expect(await screen.findByText('Muitas perguntas seguidas.')).toBeInTheDocument();
    expect(screen.getByLabelText('Pergunta para a Atena')).toHaveValue('Qual o horário?');
  });

  it('mostra aviso amigável quando a Atena está indisponível', async () => {
    server.use(
      http.get(`*${API}/atena`, () =>
        HttpResponse.json(state({ available: false, unavailableMessage: 'A Atena está indisponível no momento.' })),
      ),
    );
    renderApp({ route: '/atena', session: 'SELLER' });
    expect(await screen.findByText('Atena indisponível')).toBeInTheDocument();
    expect(screen.getByLabelText('Pergunta para a Atena')).toBeDisabled();
  });

  it('limpa o histórico com confirmação', async () => {
    let cleared = false;
    server.use(
      http.get(`*${API}/atena`, () => HttpResponse.json(state({ messages: [msg('1', 'USER', 'Oi'), msg('2', 'ASSISTANT', 'Olá!')] }))),
      http.delete(`*${API}/atena/messages`, () => {
        cleared = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp({ route: '/atena', session: 'SELLER' });
    await user.click(await screen.findByRole('button', { name: 'Limpar' }));
    await user.click(await screen.findByRole('button', { name: 'Limpar', hidden: false }));
    await waitFor(() => expect(cleared).toBe(true));
  });
});

describe('Base da Atena (admin)', () => {
  it('edita e salva a base', async () => {
    let saved: unknown = null;
    const base = { content: 'Texto antigo', characterCount: 12, updatedAt: null, updatedBy: null, apiKeyConfigured: true, model: 'modelo-x' };
    server.use(
      http.get(`*${API}/atena/knowledge`, () => HttpResponse.json(base)),
      http.put(`*${API}/atena/knowledge`, async ({ request }) => {
        saved = await request.json();
        return HttpResponse.json({ ...base, content: 'Texto novo', characterCount: 10 });
      }),
    );
    renderApp({ route: '/painel/atena', session: 'ADMIN' });
    const area = await screen.findByLabelText('Base de conhecimento');
    expect(screen.getByText('Chave configurada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar base' })).toBeDisabled();
    await user.clear(area);
    await user.type(area, 'Texto novo');
    await user.click(screen.getByRole('button', { name: 'Salvar base' }));
    await waitFor(() => expect(saved).toEqual({ content: 'Texto novo' }));
  });
});
