import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, server } from '@/test/server';

const user = userEvent.setup();

const sent = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
  body: 'Caixa aberto no lounge',
  audienceRoles: [],
  author: null,
  scheduledFor: null,
  sentAt: '2026-11-20T16:40:00.000Z',
  canceledAt: null,
  recipientCount: 40,
  readCount: 38,
  createdAt: '2026-11-20T16:40:00.000Z',
};
const scheduled = {
  ...sent,
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',
  body: 'Portões abrem em 30 min',
  sentAt: null,
  scheduledFor: '2026-11-21T11:00:00.000Z',
  readCount: 0,
};

describe('Comunicado (admin)', () => {
  it('conta o público, pede confirmação e envia agora', async () => {
    let body: Record<string, unknown> | null = null;
    const counts: string[] = [];
    server.use(
      http.get(`*${API}/announcements`, () => HttpResponse.json({ items: [sent] })),
      http.get(`*${API}/announcements/audience-count`, ({ request }) => {
        const roles = new URL(request.url).searchParams.get('roles') ?? '';
        counts.push(roles);
        return HttpResponse.json({ count: roles === 'SELLER' ? 12 : 40 });
      }),
      http.post(`*${API}/announcements`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...sent, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03', body: String(body.body) }, { status: 201 });
      }),
    );
    renderApp({ route: '/painel/comunicados', session: 'ADMIN' });
    expect(await screen.findByText('Caixa aberto no lounge')).toBeInTheDocument();
    expect(screen.getByText(/38 lidos/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Enviar para 40 pessoas' })).toBeDisabled();

    await user.type(screen.getByLabelText('Mensagem'), 'Pitch começa em 10 minutos');
    expect(screen.getAllByText('Pitch começa em 10 minutos').length).toBeGreaterThan(0); // prévia
    await user.click(screen.getByRole('button', { name: 'Vendedores' }));
    const send = await screen.findByRole('button', { name: 'Enviar para 12 pessoas' });
    await user.click(send);
    // confirmação antes de enviar
    expect(body).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(body).toEqual({ body: 'Pitch começa em 10 minutos', audienceRoles: ['SELLER'] }));
    expect(counts).toContain('SELLER');
  });

  it('agenda com horário do evento e cancela um envio agendado', async () => {
    let created: Record<string, unknown> | null = null;
    let canceled = false;
    server.use(
      http.get(`*${API}/announcements`, () => HttpResponse.json({ items: [scheduled] })),
      http.get(`*${API}/announcements/audience-count`, () => HttpResponse.json({ count: 40 })),
      http.post(`*${API}/announcements`, async ({ request }) => {
        created = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(scheduled, { status: 201 });
      }),
      http.post(`*${API}/announcements/${scheduled.id}/cancel`, () => {
        canceled = true;
        return HttpResponse.json({ ...scheduled, canceledAt: '2026-11-20T17:00:00.000Z' });
      }),
    );
    renderApp({ route: '/painel/comunicados', session: 'ADMIN' });
    await user.type(await screen.findByLabelText('Mensagem'), 'Reunião geral');
    await user.click(screen.getByRole('radio', { name: 'Agendar' }));
    await user.type(screen.getByLabelText('Enviar em'), '2026-11-21T08:00');
    await user.click(await screen.findByRole('button', { name: 'Agendar para 40 pessoas' }));
    await user.click(await screen.findByRole('button', { name: 'Agendar' }));
    await waitFor(() => expect(created).toMatchObject({ body: 'Reunião geral', scheduledFor: '2026-11-21T11:00:00.000Z' }));

    await user.click(await screen.findByRole('button', { name: 'Cancelar envio' }));
    await user.click(await screen.findByRole('button', { name: 'Cancelar envio', hidden: false }));
    await waitFor(() => expect(canceled).toBe(true));
  });
});
