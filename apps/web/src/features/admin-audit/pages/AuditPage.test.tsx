import type { AuditLogListResponse } from '@credenciador/shared';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';

const list = (items: AuditLogListResponse['items']): AuditLogListResponse => ({
  items,
  page: 1,
  pageSize: 25,
  total: items.length,
  totalPages: 1,
});

const log = {
  id: '77777777-7777-4777-8777-777777777771',
  occurredAt: '2026-12-05T13:00:00.000Z',
  action: 'ticket.validation.duplicate',
  outcome: 'FAILURE',
  actor: { userId: null, roles: ['CREDENTIALER'] as string[], label: 'Carla Porta' },
  entityType: 'ticket',
  entityId: 'abc',
  ip: '203.0.113.9',
  userAgent: null,
  requestId: null,
  metadata: { method: 'QR_NATIVE' },
} as const;

describe('AuditPage', () => {
  it('mostra rótulos em português e expande os metadados', async () => {
    server.use(
      http.get('*/api/v1/users', () => HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0, totalPages: 1, counts: { active: 0, invited: 0, blocked: 0, deactivated: 0 } })),
      http.get('*/api/v1/audit-logs', () => HttpResponse.json(list([log]))),
    );
    renderApp({ route: '/painel/auditoria', session: 'ADMIN' });
    const row = await screen.findByRole('button', { name: /Check-in repetido no dia/ }, { timeout: 5000 });
    expect(row).toHaveTextContent('Carla Porta');
    expect(row).toHaveTextContent('Credenciador');
    expect(row).toHaveTextContent('IP 203.0.113.9');
    expect(screen.queryByText('QR_NATIVE')).not.toBeInTheDocument();
    await userEvent.click(row);
    expect(await screen.findByText('QR_NATIVE')).toBeInTheDocument();
  });

  it('filtra por resultado e mostra vazio', async () => {
    const seen: string[] = [];
    server.use(
      http.get('*/api/v1/users', () => HttpResponse.json({ items: [], page: 1, pageSize: 100, total: 0, totalPages: 1, counts: { active: 0, invited: 0, blocked: 0, deactivated: 0 } })),
      http.get('*/api/v1/audit-logs', ({ request }) => {
        const outcome = new URL(request.url).searchParams.get('outcome');
        if (outcome) seen.push(outcome);
        return HttpResponse.json(list(outcome ? [] : [log]));
      }),
    );
    renderApp({ route: '/painel/auditoria', session: 'ADMIN' });
    await screen.findByRole('button', { name: /Check-in repetido no dia/ }, { timeout: 5000 });
    await userEvent.click(screen.getByRole('combobox', { name: 'Resultado' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Sucesso' }));
    await waitFor(() => expect(seen).toContain('SUCCESS'));
    expect(await screen.findByText('Nenhum registro com esses filtros')).toBeInTheDocument();
  });
});
