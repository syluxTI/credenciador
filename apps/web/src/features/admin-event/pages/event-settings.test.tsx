import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { eventFixture } from '@/test/fixtures';
import { renderApp } from '@/test/render';
import { API, server } from '@/test/server';

const user = userEvent.setup();

describe('Configuração do evento', () => {
  it('carrega o evento e salva alterações no fuso do evento', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/events`, () => HttpResponse.json({ items: [eventFixture] })),
      http.get(`*${API}/products`, () => HttpResponse.json({ items: [], validFrom: null, validTo: null })),
      http.patch(`*${API}/events/${eventFixture.id}`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...eventFixture, name: body.name as string, updatedAt: '2026-11-16T10:00:00.000Z' });
      }),
    );
    renderApp({ route: '/painel/evento', session: 'ADMIN' });
    const name = await screen.findByLabelText(/Nome do evento/);
    expect(name).toHaveValue('Congresso Teste 2026');
    // 12:00 UTC em São Paulo = 09:00
    expect(screen.getByLabelText('Início')).toHaveValue('2026-12-05T09:00');
    await user.clear(name);
    await user.type(name, 'Congresso Novo');
    await user.click(screen.getByRole('switch', { name: /QR externo exige conferência/ }));
    await user.click(screen.getByRole('button', { name: 'Salvar evento' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({
      name: 'Congresso Novo',
      startsAt: '2026-12-05T12:00:00.000Z',
      timezone: 'America/Sao_Paulo',
      externalQrRequiresConfirmation: true,
    });
  });

  it('valida o nome antes de enviar', async () => {
    let called = false;
    server.use(
      http.get(`*${API}/events`, () => HttpResponse.json({ items: [eventFixture] })),
      http.get(`*${API}/products`, () => HttpResponse.json({ items: [], validFrom: null, validTo: null })),
      http.patch(`*${API}/events/${eventFixture.id}`, () => ((called = true), HttpResponse.json(eventFixture))),
    );
    renderApp({ route: '/painel/evento', session: 'ADMIN' });
    await user.clear(await screen.findByLabelText(/Nome do evento/));
    await user.click(screen.getByRole('button', { name: 'Salvar evento' }));
    expect(await screen.findByText('Informe o nome do evento')).toBeInTheDocument();
    expect(called).toBe(false);
  });
});
