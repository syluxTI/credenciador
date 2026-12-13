import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/test/render';
import { server } from '@/test/server';
import { dayKey, loadHostLog, recordBeat, recordHostPrint, recordPrintDialog, resetHostStateForTests } from './host-station';
import { resetPrintLabelsForTests, savePrintLabels } from './label-config';
import { resetPoolForTests } from './printer-pool';

const printMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('./print', () => ({ printLabels: printMock }));

const entry = (id: string, over: Partial<Parameters<typeof recordHostPrint>[0]> = {}) => ({
  id,
  at: new Date().toISOString(),
  name: 'Maria Souza',
  by: 'Caio',
  ok: true,
  ...over,
});

/** Heartbeat simulado: devolve o nome recebido (como a API) e guarda os nomes anunciados. */
function mockHeartbeat(status = 200) {
  const names: string[] = [];
  server.use(
    http.put('*/api/v1/badge-labels/stations/:id', async ({ params, request }) => {
      const { name } = (await request.json()) as { name: string };
      names.push(name);
      return status === 200
        ? HttpResponse.json({
            station: { id: String(params.id), name, printer: null, userName: 'Caio', lastSeenAt: new Date().toISOString(), online: true },
            pendingJobIds: [],
          })
        : HttpResponse.json({ statusCode: 500, code: 'X', message: 'x' }, { status });
    }),
    http.delete('*/api/v1/badge-labels/stations/:id', () => new HttpResponse(null, { status: 204 })),
  );
  return names;
}

beforeEach(() => {
  localStorage.clear();
  resetPrintLabelsForTests();
  resetHostStateForTests();
  resetPoolForTests();
  printMock.mockClear();
});

describe('registro local do host', () => {
  it('guarda por dia, atualiza pelo id e apaga dias antigos', () => {
    localStorage.setItem('horsepass:print-log:2000-01-01', '[]');
    recordHostPrint(entry('a', { ok: false }));
    recordHostPrint(entry('a'));
    recordHostPrint(entry('b'));
    const stored = loadHostLog();
    expect(stored.map((e) => e.id)).toEqual(['a', 'b']);
    expect(stored[0]!.ok).toBe(true);
    expect(localStorage.getItem('horsepass:print-log:2000-01-01')).toBeNull();
    expect(localStorage.getItem(`horsepass:print-log:${dayKey()}`)).not.toContain('qr');
  });

  it('ignora conteúdo corrompido', () => {
    localStorage.setItem(`horsepass:print-log:${dayKey()}`, '{ruim');
    expect(loadHostLog()).toEqual([]);
  });
});

describe('página do computador de impressão', () => {
  it('endereço antigo /credenciamento/impressora leva a /credenciamento/impressao', async () => {
    savePrintLabels(false);
    mockHeartbeat();
    const { router } = renderApp({ route: '/credenciamento/impressora', session: 'CREDENTIALER' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/credenciamento/impressao'));
    expect(await screen.findByTestId('host-status')).toBeInTheDocument();
  });

  it('desligado: explica e o botão liga o host (persistido no aparelho)', async () => {
    savePrintLabels(false);
    mockHeartbeat();
    renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    expect(await screen.findByTestId('host-status')).toHaveAttribute('data-state', 'off');
    // Sem nome não liga: cada computador aparece no celular com o seu nome.
    const ligar = screen.getByRole('button', { name: 'Usar este computador como host de impressão' });
    expect(ligar).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Nome deste computador'), 'Portão C{Enter}');
    expect(localStorage.getItem('horsepass:print-labels')).toBe('on');
    expect(localStorage.getItem('horsepass:door-entry-point')).toBe('Portão C');
    await waitFor(() => expect(screen.getByTestId('host-status')).toHaveAttribute('data-state', 'ready'));
    expect(screen.getByText('Pronto para imprimir')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('host-off'));
    expect(localStorage.getItem('horsepass:print-labels')).toBe('off');
    expect(screen.getByTestId('host-status')).toHaveAttribute('data-state', 'off');
  });

  it('aberta pelo atalho com várias impressoras: guarda a impressora deste Chrome, sugere o nome do computador e anuncia os dois', async () => {
    savePrintLabels(false);
    const bodies: Record<string, unknown>[] = [];
    mockHeartbeat();
    server.use(
      http.put('*/api/v1/badge-labels/stations/:id', async ({ params, request }) => {
        const body = (await request.json()) as { name: string; printer?: string };
        bodies.push(body);
        return HttpResponse.json({
          station: { id: String(params.id), name: body.name, printer: body.printer ?? null, userName: 'Caio', lastSeenAt: new Date().toISOString(), online: true },
          pendingJobIds: [],
        });
      }),
    );
    renderApp({
      route: '/credenciamento/impressao?impressora=QL-820NWB%202&computador=Port%C3%A3o%20A',
      session: 'CREDENTIALER',
    });
    expect(await screen.findByTestId('host-printer')).toHaveTextContent('Impressora deste Chrome: QL-820NWB 2');
    expect(localStorage.getItem('horsepass:print-printer')).toBe('QL-820NWB 2');
    expect(screen.getByLabelText('Nome deste computador')).toHaveValue('Portão A');
    await userEvent.click(screen.getByRole('button', { name: 'Usar este computador como host de impressão' }));
    await waitFor(() => expect(bodies).toContainEqual({ name: 'Portão A', printer: 'QL-820NWB 2' }));
    expect(await screen.findByTestId('host-name')).toHaveTextContent('Portão A · QL-820NWB 2');
  });

  it('nome já salvo no aparelho não é trocado pelo do atalho', async () => {
    localStorage.setItem('horsepass:door-entry-point', 'Portão B');
    savePrintLabels(false);
    mockHeartbeat();
    renderApp({ route: '/credenciamento/impressao?impressora=QL-810W&computador=Outro', session: 'CREDENTIALER' });
    expect(await screen.findByLabelText('Nome deste computador')).toHaveValue('Portão B');
    expect(screen.getByTestId('host-printer')).toHaveTextContent('QL-810W');
  });

  it('janela de impressão apareceu (Chrome sem --kiosk-printing): aviso vermelho com o que fazer; "Entendi" fecha', async () => {
    savePrintLabels(true);
    mockHeartbeat();
    renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    await screen.findByTestId('host-status');
    expect(screen.queryByTestId('host-print-dialog')).not.toBeInTheDocument();
    act(() => recordPrintDialog('2026-11-18T13:05:00.000Z'));
    expect(await screen.findByText('A impressão pediu confirmação')).toBeInTheDocument();
    expect(screen.getByTestId('host-print-dialog')).toHaveTextContent('este Chrome não imprime sozinho');
    await userEvent.click(screen.getByRole('button', { name: 'Entendi' }));
    expect(screen.queryByTestId('host-print-dialog')).not.toBeInTheDocument();
  });

  it('sem conexão quando o heartbeat falha', async () => {
    savePrintLabels(true);
    mockHeartbeat(500);
    renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    await waitFor(() => expect(screen.getByTestId('host-status')).toHaveAttribute('data-state', 'offline'));
    expect(screen.getByText('Sem conexão com o servidor')).toBeInTheDocument();
  });

  it('aba em segundo plano', async () => {
    savePrintLabels(true);
    mockHeartbeat();
    renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    await waitFor(() => expect(screen.getByTestId('host-status')).toHaveAttribute('data-state', 'ready'));
    const spy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(screen.getByTestId('host-status')).toHaveAttribute('data-state', 'hidden');
    spy.mockRestore();
  });

  it('lista as etiquetas de hoje (mais recentes primeiro) e conta só as impressas', async () => {
    savePrintLabels(true);
    mockHeartbeat();
    recordHostPrint(entry('a', { name: 'Ana', at: '2026-11-18T12:00:00.000Z' }));
    recordHostPrint(entry('b', { name: 'Bia', at: '2026-11-18T13:00:00.000Z', ok: false }));
    recordHostPrint(entry('c', { name: 'Caco', at: '2026-11-18T14:00:00.000Z', by: '' }));
    renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    const items = await screen.findAllByTestId('host-log-item');
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Caco'),
      expect.stringContaining('Bia'),
      expect.stringContaining('Ana'),
    ]);
    expect(items[1]).toHaveTextContent('Falhou');
    expect(items[2]).toHaveTextContent('Pedida por Caio');
    expect(screen.getByTestId('host-count')).toHaveTextContent('2');
  });

  it('etiqueta de teste imprime neste computador e o nome pode ser trocado', async () => {
    savePrintLabels(true);
    const names = mockHeartbeat();
    renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    await userEvent.click(await screen.findByRole('button', { name: 'Imprimir etiqueta de teste' }));
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('host-last-test')).toHaveTextContent('Etiqueta de teste enviada');
    const input = screen.getByLabelText('Trocar o nome (ponto de entrada)');
    await userEvent.type(input, 'Portão B');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar nome' }));
    expect(localStorage.getItem('horsepass:door-entry-point')).toBe('Portão B');
    // anuncia na hora (sem esperar o ciclo) e mostra o nome confirmado pelo servidor
    await waitFor(() => expect(names.at(-1)).toBe('Portão B'));
    await waitFor(() => expect(screen.getByTestId('host-name')).toHaveTextContent('Portão B'));
  });

  it('beat registrado direto: pronto; depois falha vira sem conexão', async () => {
    savePrintLabels(true);
    mockHeartbeat();
    renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    await waitFor(() => expect(screen.getByTestId('host-status')).toHaveAttribute('data-state', 'ready'));
    act(() => recordBeat(false));
    expect(screen.getByTestId('host-status')).toHaveAttribute('data-state', 'offline');
  });

  it('impressoras do computador: sem o programa avisa e oferece o atalho; com ele lista cada uma com nome e estado', async () => {
    savePrintLabels(true);
    mockHeartbeat();
    const view = renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    expect(await screen.findByTestId('pool-agent-missing')).toHaveTextContent('HorsePass-Impressao.cmd');
    view.unmount();

    resetPoolForTests();
    recordHostPrint(entry('p1', { printer: 'Impressora 1' }));
    server.use(
      http.get('http://127.0.0.1:17365/status', () =>
        HttpResponse.json({
          ok: true,
          version: '1',
          jobs: [],
          printers: [
            { name: 'Brother QL-820NWB', driver: 'Brother QL-820NWB', port: 'USB004', online: false, supported: true, queued: 0 },
            { name: 'Brother QL-810W', driver: 'Brother QL-810W', port: 'USB002', online: true, supported: true, queued: 0 },
          ],
        }),
      ),
    );
    renderApp({ route: '/credenciamento/impressao', session: 'CREDENTIALER' });
    expect(await screen.findByTestId('pool-summary')).toHaveTextContent('1 de 2 prontas');
    const rows = screen.getAllByTestId('pool-printer');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByTestId('pool-printer-alias')).toHaveTextContent('Impressora 1');
    expect(within(rows[0]!).getByTestId('pool-printer-status')).toHaveTextContent('Pronta');
    expect(within(rows[0]!).getByTestId('pool-printer-count')).toHaveTextContent('1 hoje');
    expect(within(rows[1]!).getByTestId('pool-printer-status')).toHaveTextContent('Desligada');
    expect(screen.getByTestId('host-log-printer')).toHaveTextContent('Impressora 1');
    expect(screen.queryByTestId('pool-agent-missing')).not.toBeInTheDocument();
  });
});
