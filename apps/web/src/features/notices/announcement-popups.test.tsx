import type { NoticeItem } from '@credenciador/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { SseClient } from '@/lib/sse';
import { SseContext } from '@/lib/use-sse';
import { renderWithProviders } from '@/test/render';
import { API, server } from '@/test/server';
import { AnnouncementPopups } from './AnnouncementPopups';

const notice = (n: number, over: Partial<NoticeItem> = {}): NoticeItem => ({
  id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb0${String(n)}`,
  kind: 'ANNOUNCEMENT',
  title: 'Anderson',
  body: `Comunicado ${String(n)}`,
  author: null,
  sentAt: new Date().toISOString(),
  read: false,
  metadata: {},
  ...over,
});

function setup(items: NoticeItem[] = []) {
  const reads: unknown[] = [];
  server.use(
    http.get(`*${API}/notices`, () =>
      HttpResponse.json({ items, page: 1, pageSize: 20, total: items.length, totalPages: 1, unreadCount: items.length }),
    ),
    http.post(`*${API}/notices/read`, async ({ request }) => {
      reads.push(await request.json());
      return HttpResponse.json({ unreadCount: 0 });
    }),
  );
  const handlers: Record<string, (payload: unknown) => void> = {};
  const fake = {
    subscribe: (name: string, handler: (payload: unknown) => void) => {
      handlers[name] = handler;
      return () => undefined;
    },
  } as unknown as SseClient;
  renderWithProviders(
    <SseContext.Provider value={fake}>
      <AnnouncementPopups />
    </SseContext.Provider>,
    { session: 'SELLER' },
  );
  const emit = (n: NoticeItem) => act(() => handlers['aviso:novo']!({ notice: n }));
  return { reads, emit };
}

describe('Comunicados em pop-up', () => {
  it('abre ao receber um comunicado por SSE e "Entendi" marca como lido e fecha', async () => {
    const { reads, emit } = setup();
    emit(notice(1));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Comunicado 1');
    await userEvent.click(screen.getByRole('button', { name: 'Entendi' }));
    await waitFor(() => expect(reads).toEqual([{ ids: [notice(1).id] }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('enfileira dois seguidos, um de cada vez, sem repetir o mesmo', async () => {
    const { emit } = setup();
    emit(notice(1));
    emit(notice(2));
    emit(notice(1));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Comunicado 1');
    expect(screen.queryByText('Comunicado 2')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entendi' }));
    expect(await screen.findByText('Comunicado 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entendi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('aviso que não é comunicado não abre pop-up', async () => {
    const { emit } = setup();
    emit(notice(3, { kind: 'SALE', title: null, body: 'Venda nova' }));
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ao abrir mostra os comunicados ainda não lidos e ignora os lidos', async () => {
    setup([notice(4, { read: true }), notice(5)]);
    expect(await screen.findByRole('dialog')).toHaveTextContent('Comunicado 5');
    expect(screen.queryByText('Comunicado 4')).not.toBeInTheDocument();
  });
});
