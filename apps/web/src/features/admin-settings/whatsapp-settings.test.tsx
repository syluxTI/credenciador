import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

const iso = '2026-11-01T12:00:00.000Z';

const connection = (over: Record<string, unknown> = {}) => ({
  configured: true,
  source: 'database',
  baseUrl: 'https://velha.uazapi.com',
  tokenHint: 'abcd',
  state: 'connected',
  connected: true,
  error: null,
  updatedAt: iso,
  ...over,
});

function mockConnection(initial: Record<string, unknown> = {}) {
  const calls: { method: string; body: unknown }[] = [];
  let current = connection(initial);
  server.use(
    http.get('*/api/v1/badge-labels/stations', () => HttpResponse.json({ items: [] })),
    http.get('*/api/v1/whatsapp/connection', () => HttpResponse.json(current)),
    http.put('*/api/v1/whatsapp/connection', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      calls.push({ method: 'PUT', body });
      current = connection({ baseUrl: String(body['baseUrl']), tokenHint: 'novo' });
      return HttpResponse.json(current);
    }),
    http.delete('*/api/v1/whatsapp/connection', () => {
      calls.push({ method: 'DELETE', body: null });
      current = connection({ configured: false, state: 'unconfigured', connected: false, baseUrl: null, tokenHint: null, source: null });
      return HttpResponse.json(current);
    }),
  );
  return calls;
}

async function openWhatsapp() {
  renderApp({ route: '/inicio', session: 'ADMIN' });
  await userEvent.click(await screen.findByRole('button', { name: 'Configurações' }));
  return within(await screen.findByTestId('settings-whatsapp'));
}

describe('Configurações: conexão uazapi', () => {
  it('mostra o estado, a Server URL salva e o token só como dica', async () => {
    mockConnection();
    const section = await openWhatsapp();
    expect(await section.findByText('Conectado')).toBeInTheDocument();
    expect(section.getByText('Usada para enviar os acessos da equipe pelo WhatsApp.')).toBeInTheDocument();
    expect(section.getByLabelText('Server URL')).toHaveValue('https://velha.uazapi.com');
    expect(section.getByLabelText('Token da instância')).toHaveAttribute('placeholder', '•••• abcd');
    expect(section.getByLabelText('Token da instância')).toHaveAttribute('type', 'password');
  });

  it('salvar sem digitar token não reenvia o token', async () => {
    const calls = mockConnection();
    const section = await openWhatsapp();
    const url = await section.findByLabelText('Server URL');
    await userEvent.clear(url);
    await userEvent.type(url, 'https://nova.uazapi.com/');
    await userEvent.click(section.getByRole('button', { name: 'Salvar e testar' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'PUT', body: { baseUrl: 'https://nova.uazapi.com' } }]));
    expect(calls[0]?.body).not.toHaveProperty('token');
  });

  it('valida a Server URL no cliente antes de salvar', async () => {
    const calls = mockConnection();
    const section = await openWhatsapp();
    const url = await section.findByLabelText('Server URL');
    await userEvent.clear(url);
    await userEvent.type(url, 'uazapi.com');
    await userEvent.click(section.getByRole('button', { name: 'Salvar e testar' }));
    expect(await section.findByText(/Informe a Server URL completa/)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('remover pede confirmação e apaga a conexão', async () => {
    const calls = mockConnection();
    const section = await openWhatsapp();
    await userEvent.click(await section.findByRole('button', { name: 'Remover conexão' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', body: null }]));
    expect(await section.findByText('Não configurado')).toBeInTheDocument();
  });

  it('erro da conexão aparece no painel', async () => {
    mockConnection({ state: 'error', connected: false, error: 'Token recusado pela uazapi.' });
    const section = await openWhatsapp();
    expect(await section.findByText('Token recusado pela uazapi.')).toBeInTheDocument();
  });
});
