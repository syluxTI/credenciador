import type { BadgeLabel } from '@credenciador/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eventFixture } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/server';
import BadgeLabelsPage from './pages/BadgeLabelsPage';

const printMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/features/door/label/print', () => ({ printLabels: printMock }));

const CATEGORY_ID = '77777777-7777-4777-8777-777777777771';
const item = (n: number): BadgeLabel => ({
  ticketId: `88888888-8888-4888-8888-${String(n).padStart(12, '0')}`,
  customerId: '44444444-4444-4444-8444-444444444441',
  name: `Pessoa ${n}`,
  tier: 'GOLD',
  category: 'Gold',
  qrPayload: `CRD1:t${n}`,
  printCount: 0,
  lastPrintedAt: null,
});

function mockApi(total: number, count: number) {
  const bodies: { batch: unknown[]; prints: Record<string, unknown>[] } = { batch: [], prints: [] };
  server.use(
    http.get('*/api/v1/events/*/categories', () =>
      HttpResponse.json({ items: [{ id: CATEGORY_ID, name: 'Gold', tier: 'GOLD', ticketCount: total, activeTodayCount: 0 }] }),
    ),
    http.post('*/api/v1/badge-labels/batch', async ({ request }) => {
      bodies.batch.push(await request.json());
      return HttpResponse.json({ items: Array.from({ length: count }, (_, i) => item(i + 1)), total });
    }),
    http.post('*/api/v1/badge-labels/prints', async ({ request }) => {
      bodies.prints.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ recorded: count, replayed: false, items: [] });
    }),
  );
  return bodies;
}

beforeEach(() => printMock.mockClear());

describe('BadgeLabelsPage', () => {
  it('busca o lote da categoria, imprime e registra BATCH', async () => {
    const bodies = mockApi(3, 3);
    renderWithProviders(<BadgeLabelsPage />, { session: 'ADMIN' });
    expect(eventFixture.id).toBeTruthy();
    await userEvent.click(await screen.findByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: /Gold/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Buscar etiquetas' }));
    expect(await screen.findByTestId('batch-count')).toHaveTextContent('3 etiquetas prontas');
    expect(bodies.batch[0]).toMatchObject({ categoryId: CATEGORY_ID, onlyNotPrinted: true });
    await userEvent.click(screen.getByRole('button', { name: 'Imprimir 3 etiquetas' }));
    await waitFor(() => expect(bodies.prints).toHaveLength(1));
    expect(printMock).toHaveBeenCalledTimes(1);
    expect(bodies.prints[0]).toMatchObject({ kind: 'BATCH' });
    expect((bodies.prints[0]?.ticketIds as string[]).length).toBe(3);
  });

  it('avisa quando o total passou do limite', async () => {
    mockApi(900, 500);
    renderWithProviders(<BadgeLabelsPage />, { session: 'ADMIN' });
    await userEvent.click(await screen.findByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: /Gold/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Buscar etiquetas' }));
    expect(await screen.findByText('O lote foi limitado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir 500 etiquetas' })).toBeInTheDocument();
  });
});
