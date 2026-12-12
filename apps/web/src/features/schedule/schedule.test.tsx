import type { ScheduleResponse } from '@credenciador/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { API, server } from '@/test/server';

const user = userEvent.setup();

const item = (id: string, over: Record<string, unknown>) => ({
  id: `cccccccc-cccc-4ccc-8ccc-cccccccccc0${id}`,
  day: '2026-11-20',
  startTime: '09:00',
  endTime: null,
  title: 'Atividade',
  speaker: null,
  location: null,
  isHighlight: false,
  sortOrder: 0,
  isNow: false,
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...over,
});

const data: ScheduleResponse = {
  eventName: 'Evento Teste',
  info: { venue: null, capacity: 500, cashierLocation: 'Balcão A', ticketTypes: ['VIP', 'Gold'] },
  days: [
    {
      date: '2026-11-20',
      label: 'Dia 1',
      weekdayLabel: 'sexta, 20/11',
      isToday: true,
      items: [
        item('1', { title: 'Abertura', startTime: '09:00', location: 'Palco' }),
        item('2', { title: 'Painel central', startTime: '10:00', isNow: true, speaker: 'Fulano', isHighlight: true }),
      ],
    },
    {
      date: '2026-11-21',
      label: 'Dia 2',
      weekdayLabel: 'sábado, 21/11',
      isToday: false,
      items: [item('3', { day: '2026-11-21', title: 'Encerramento', startTime: '17:00' })],
    },
  ],
};

describe('Cronograma', () => {
  it('abre no dia de hoje, destaca o item Agora, troca de dia e mostra o quadro', async () => {
    server.use(http.get(`*${API}/schedule`, () => HttpResponse.json(data)));
    renderApp({ route: '/cronograma', session: 'SELLER' });
    const list = await screen.findByRole('list', { name: 'Atividades do Dia 1' });
    expect(within(list).getByText('Painel central')).toBeInTheDocument();
    expect(within(list).getByText('Agora')).toBeInTheDocument();
    expect(screen.getByText('500 lugares')).toBeInTheDocument();
    expect(screen.getByText('Balcão A')).toBeInTheDocument();
    expect(screen.getByText('VIP, Gold')).toBeInTheDocument();
    expect(screen.getByText('a confirmar')).toBeInTheDocument(); // local sem dado
    await user.click(screen.getByRole('tab', { name: /Dia 2/ }));
    expect(await screen.findByText('Encerramento')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Perguntar para a Atena/ })).toHaveAttribute('href', '/atena');
  });

  it('mostra estado vazio quando o dia não tem atividades', async () => {
    server.use(
      http.get(`*${API}/schedule`, () =>
        HttpResponse.json({ ...data, days: [{ ...data.days[0], items: [] }] }),
      ),
    );
    renderApp({ route: '/cronograma', session: 'SELLER' });
    expect(await screen.findByText('Cronograma em breve')).toBeInTheDocument();
  });
});

describe('Cronograma (admin)', () => {
  it('cria uma atividade e exclui com confirmação', async () => {
    let created: Record<string, unknown> | null = null;
    let deleted = false;
    server.use(
      http.get(`*${API}/schedule`, () => HttpResponse.json(data)),
      http.post(`*${API}/schedule`, async ({ request }) => {
        created = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(item('9', created), { status: 201 });
      }),
      http.delete(`*${API}/schedule/${item('1', {}).id}`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp({ route: '/painel/cronograma', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Nova atividade' }));
    await user.click(await screen.findByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Informe a atividade')).toBeInTheDocument();
    expect(created).toBeNull();
    await user.type(screen.getByLabelText(/Início/), '11:30');
    await user.type(screen.getByLabelText(/Atividade/), 'Almoço');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(created).toMatchObject({ day: '2026-11-20', startTime: '11:30', title: 'Almoço' }));

    await user.click(await screen.findByRole('button', { name: 'Excluir Abertura' }));
    await user.click(await screen.findByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(deleted).toBe(true));
  });
});
