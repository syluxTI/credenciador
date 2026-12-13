import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '@/test/server';
import type * as LabelImage from './label-image';
import { layoutName, wrapLines, type Measure } from './label-image';
import { AGENT_URL, AGENT_VERSION, type AgentPrinter } from './local-agent';
import {
  AGENT_MISSING_MESSAGE,
  NO_PRINTER_MESSAGE,
  PoolError,
  poolTiming,
  printOnThisComputer,
  printWithPool,
  refreshPool,
  resetPoolForTests,
  setPrinterAlias,
  setPrinterEnabled,
  testPrinter,
} from './printer-pool';
import { TEST_LABEL } from './test-label';
import { windowsLauncherScript } from './windows-launcher';

const printMock = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('./print', () => ({ printLabels: printMock }));
vi.mock('./label-image', async (original) => ({
  ...(await original<typeof LabelImage>()),
  renderLabelPng: () => Promise.resolve('UE5H'),
}));

const printer = (name: string, port: string, over: Partial<AgentPrinter> = {}): AgentPrinter => ({
  name,
  driver: 'Brother QL-810W',
  port,
  online: true,
  supported: true,
  queued: 0,
  ...over,
});

interface Sent {
  id: string;
  printer: string;
  media: string;
}

function mockAgent(printers: AgentPrinter[], fails: (sent: Sent) => boolean = () => false, version = AGENT_VERSION) {
  const sent: Sent[] = [];
  const cancelled: string[] = [];
  const jobs = new Map<string, { printer: string; problem: boolean }>();
  server.use(
    http.get(`${AGENT_URL}/status`, () =>
      HttpResponse.json({
        ok: true,
        version,
        printers,
        jobs: [...jobs].map(([id, job]) => ({ id, printer: job.printer, state: job.problem ? 'printing' : 'done', problem: job.problem })),
      }),
    ),
    http.post(`${AGENT_URL}/print`, async ({ request }) => {
      const body = (await request.json()) as Sent & { png: string };
      sent.push({ id: body.id, printer: body.printer, media: body.media });
      jobs.set(body.id, { printer: body.printer, problem: fails(body) });
      return HttpResponse.json({ ok: true });
    }),
    http.post(`${AGENT_URL}/cancel`, async ({ request }) => {
      const { id } = (await request.json()) as { id: string };
      cancelled.push(id);
      jobs.delete(id);
      return HttpResponse.json({ ok: true });
    }),
  );
  return { sent, cancelled };
}

beforeEach(() => {
  localStorage.clear();
  resetPoolForTests();
  printMock.mockClear();
  poolTiming.pollMs = 1;
  poolTiming.problemGraceMs = 0;
  poolTiming.waitTimeoutMs = 500;
  poolTiming.cooldownMs = 60_000;
});

describe('pool de impressoras do host', () => {
  it('nomeia as impressoras pela porta, guarda no aparelho e ignora fila sem o driver da Brother', async () => {
    mockAgent([
      printer('Brother QL-820NWB', 'USB004'),
      printer('Brother QL-810W', 'USB002'),
      printer('Brother QL-810W (cópia 1)', 'USB006', { driver: 'Microsoft IPP Class Driver', supported: false }),
    ]);
    const pool = await refreshPool();
    expect(pool.agent).toBe('ready');
    expect(pool.outdated).toBe(false);
    expect(pool.printers.map((entry) => [entry.name, entry.alias, entry.usable])).toEqual([
      ['Brother QL-810W', 'Impressora 1', true],
      ['Brother QL-820NWB', 'Impressora 2', true],
      ['Brother QL-810W (cópia 1)', 'Brother QL-810W (cópia 1)', false],
    ]);
    setPrinterAlias('Brother QL-820NWB', '  Mesa da esquerda ');
    resetPoolForTests();
    const again = await refreshPool();
    expect(again.printers[1]?.alias).toBe('Mesa da esquerda');
  });

  it('reveza entre as impressoras prontas e informa em qual saiu', async () => {
    const agent = mockAgent([printer('A', 'USB001'), printer('B', 'USB002'), printer('C', 'USB003', { online: false })]);
    const used = [];
    for (let i = 0; i < 4; i += 1) used.push((await printWithPool(TEST_LABEL)).alias);
    expect(used).toEqual(['Impressora 1', 'Impressora 2', 'Impressora 1', 'Impressora 2']);
    expect(agent.sent.map((entry) => entry.printer)).toEqual(['A', 'B', 'A', 'B']);
    expect(agent.sent[0]?.media).toBe('address');
  });

  it('impressora que falha: cancela, manda para a outra e deixa a que falhou por último', async () => {
    const agent = mockAgent([printer('A', 'USB001'), printer('B', 'USB002')], (sent) => sent.printer === 'A');
    expect((await printWithPool(TEST_LABEL)).alias).toBe('Impressora 2');
    expect(agent.sent.map((entry) => entry.printer)).toEqual(['A', 'B']);
    expect(agent.cancelled).toEqual([agent.sent[0]?.id]);
    expect((await printWithPool(TEST_LABEL)).alias).toBe('Impressora 2');
    expect(agent.sent.map((entry) => entry.printer)).toEqual(['A', 'B', 'B']);
  });

  it('todas falham ou nenhuma ligada: erro com o motivo', async () => {
    mockAgent([printer('A', 'USB001')], () => true);
    await expect(printWithPool(TEST_LABEL)).rejects.toThrow('A Impressora 1 não imprimiu');
    resetPoolForTests();
    mockAgent([printer('A', 'USB001', { online: false })]);
    await expect(printWithPool(TEST_LABEL)).rejects.toThrow(NO_PRINTER_MESSAGE);
  });

  it('impressora fora do uso não recebe etiqueta', async () => {
    const agent = mockAgent([printer('A', 'USB001'), printer('B', 'USB002')]);
    await refreshPool();
    setPrinterEnabled('A', false);
    await printWithPool(TEST_LABEL);
    await printWithPool(TEST_LABEL);
    expect(agent.sent.map((entry) => entry.printer)).toEqual(['B', 'B']);
  });

  it('teste da impressora descobre o rolo colocado e guarda', async () => {
    const agent = mockAgent([printer('A', 'USB001')], (sent) => sent.media !== 'continuous');
    expect((await testPrinter(TEST_LABEL, 'A')).alias).toBe('Impressora 1');
    expect(agent.sent.map((entry) => entry.media)).toEqual(['address', 'continuous']);
    expect((await refreshPool()).printers[0]?.media).toBe('continuous');
    await printWithPool(TEST_LABEL);
    expect(agent.sent[2]?.media).toBe('continuous');
  });

  it('teste em impressora que recusa todos os rolos: erro claro', async () => {
    mockAgent([printer('A', 'USB001')], () => true);
    await expect(testPrinter(TEST_LABEL, 'A')).rejects.toThrow('recusou os dois tipos de rolo');
  });

  it('sem o programa de impressão: usa a impressão do navegador; atalho antigo é sinalizado', async () => {
    expect(await printOnThisComputer(TEST_LABEL)).toBeNull();
    expect(printMock).toHaveBeenCalledTimes(1);
    expect((await refreshPool()).agent).toBe('missing');
    await expect(printWithPool(TEST_LABEL)).rejects.toThrow(new PoolError(AGENT_MISSING_MESSAGE));
    resetPoolForTests();
    mockAgent([printer('A', 'USB001')], () => false, '0');
    expect((await refreshPool()).outdated).toBe(true);
    expect(await printOnThisComputer(TEST_LABEL)).toBe('Impressora 1');
    expect(printMock).toHaveBeenCalledTimes(1);
  });
});

describe('desenho da etiqueta em imagem', () => {
  const measure: Measure = (text, fontPx) => text.length * fontPx;

  it('quebra por palavra e corta palavra maior que a linha', () => {
    expect(wrapLines('ANA MARIA SOUZA', 10, 100, measure)).toEqual(['ANA MARIA', 'SOUZA']);
    expect(wrapLines('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 10, 100, measure)).toEqual(['ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ']);
  });

  it('nome curto fica em 13 pt; nome longo diminui e cabe em até 3 linhas; nome enorme é abreviado', () => {
    expect(layoutName('Ana Lima', false, measure)).toMatchObject({ lines: ['ANA LIMA'], pt: 13 });
    const long = layoutName('Maria Aparecida dos Santos Oliveira Pereira', true, measure);
    expect(long.lines.length).toBeLessThanOrEqual(3);
    expect(long.pt).toBeLessThan(13);
    expect(long.lines.join(' ')).toBe('MARIA APARECIDA DOS SANTOS OLIVEIRA PEREIRA');
    const huge = layoutName(
      'Maria Aparecida dos Santos Oliveira Pereira Albuquerque Cavalcanti Vasconcelos Figueiredo Montenegro Bittencourt',
      true,
      measure,
    );
    expect(huge.lines.length).toBeLessThanOrEqual(3);
    expect(huge.lines.join(' ')).toMatch(/^MARIA .*BITTENCOURT$/);
    expect(huge.lines.join(' ')).toContain('.');
  });
});

describe('atalho do Windows com instalador e programa de impressão', () => {
  const script = windowsLauncherScript('https://mirante.exemplo');

  it('é um .cmd que roda o próprio PowerShell, com quebras de linha do Windows e só ASCII', () => {
    expect(script.startsWith('<# :\r\n@echo off\r\n')).toBe(true);
    expect(script.replace(/\r\n/g, '')).not.toContain('\n');
    expect([...script].every((char) => '\t\r\n'.includes(char) || (char >= ' ' && char <= '~'))).toBe(true);
    expect(script).not.toMatch(/__[A-Z_]+__/);
  });

  it('instala o driver da Brother, sobe o programa só para este HorsePass e abre o Chrome do host', () => {
    expect(script).toContain('https://download.brother.com/');
    expect(script).toContain("Brother Industries");
    expect(script).toContain("$allowedOrigins = @('https://mirante.exemplo'.Split(',')");
    expect(script).toContain('http://127.0.0.1:$agentPort/');
    expect(script).toContain("$url = 'https://mirante.exemplo/credenciamento/impressao'");
    expect(script).toContain("$profileDir = 'C:\\HorsePassImpressao'");
    expect(script).toContain("'--kiosk-printing'");
    expect(script).toContain('msedge.exe');
  });
});
