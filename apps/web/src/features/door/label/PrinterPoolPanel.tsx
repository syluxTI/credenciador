import { Download } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, InlineAlert, Input, Select, Switch } from '@/design-system';
import { useHostLog } from './host-station';
import type { LabelMedia } from './local-agent';
import {
  ALIAS_MAX,
  setPrinterAlias,
  setPrinterEnabled,
  setPrinterMedia,
  usePool,
  usePoolRefresh,
  type PoolPrinter,
} from './printer-pool';
import { useTestPrint } from './test-label';
import { downloadWindowsLauncher, LAUNCHER_FILE_NAME } from './windows-launcher';

const MEDIA_OPTIONS: { value: LabelMedia; label: string }[] = [
  { value: 'address', label: 'Etiquetas de 29 x 90 mm (DK-11201)' },
  { value: 'continuous', label: 'Fita contínua de 62 mm (DK-22205)' },
];

function statusOf(printer: PoolPrinter): { text: string; tone: 'success' | 'danger' | 'warning' | 'neutral' } {
  if (!printer.supported) return { text: 'Sem o driver da Brother', tone: 'warning' };
  if (!printer.online) return { text: 'Desligada', tone: 'danger' };
  if (!printer.enabled) return { text: 'Fora do uso', tone: 'neutral' };
  return { text: 'Pronta', tone: 'success' };
}

function PrinterRow({ printer, printedToday }: { printer: PoolPrinter; printedToday: number }) {
  const [draft, setDraft] = useState(printer.alias);
  const { testing, printTest } = useTestPrint();
  const status = statusOf(printer);
  const commit = () => {
    if (draft.trim() === '') setDraft(printer.alias);
    else setPrinterAlias(printer.name, draft);
  };
  return (
    <li className="grid gap-3 py-3" data-testid="pool-printer" data-printer={printer.name}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="truncate text-title" data-testid="pool-printer-alias">
            {printer.alias}
          </p>
          <p className="truncate text-label text-fg-muted">
            {printer.name} · {printer.port}
          </p>
        </div>
        <span data-testid="pool-printer-status">
          <Badge tone={status.tone}>{status.text}</Badge>
        </span>
        <p className="text-label tabular-nums text-fg-muted" data-testid="pool-printer-count">
          {printedToday} hoje
        </p>
      </div>
      {printer.supported ? (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-center">
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            maxLength={ALIAS_MAX}
            autoComplete="off"
            aria-label={`Nome da ${printer.alias}`}
          />
          <Select
            value={printer.media}
            onValueChange={(value) => setPrinterMedia(printer.name, value as LabelMedia)}
            options={MEDIA_OPTIONS}
            aria-label={`Rolo da ${printer.alias}`}
          />
          <Button
            size="sm"
            variant="secondary"
            loading={testing}
            disabled={!printer.online}
            onClick={() => void printTest(printer.name)}
            data-testid="pool-printer-test"
          >
            Testar
          </Button>
          <Switch
            checked={printer.enabled}
            onCheckedChange={(value) => setPrinterEnabled(printer.name, value)}
            label="Usar esta impressora"
          />
        </div>
      ) : (
        <p className="text-label text-fg-muted">
          O Windows ligou esta impressora sem o driver da Brother. Feche o HorsePass e abra de novo pelo arquivo{' '}
          {LAUNCHER_FILE_NAME}: ele instala o driver.
        </p>
      )}
    </li>
  );
}

export function PrinterPoolPanel() {
  usePoolRefresh(true);
  const pool = usePool();
  const log = useHostLog();
  const counts = new Map<string, number>();
  for (const entry of log) if (entry.ok && entry.printer) counts.set(entry.printer, (counts.get(entry.printer) ?? 0) + 1);
  const ready = pool.printers.filter((printer) => printer.usable).length;

  return (
    <section className="grid gap-3 rounded-2xl border border-line bg-surface p-4" aria-label="Impressoras deste computador" data-testid="printer-pool">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-title">Impressoras deste computador</p>
        {pool.agent === 'ready' ? (
          <p className="text-label text-fg-muted" data-testid="pool-summary">
            {ready} de {pool.printers.length} prontas
          </p>
        ) : null}
      </div>

      {pool.agent === 'missing' ? (
        <InlineAlert tone="warning" title="Programa de impressão fechado" className="grid">
          <span className="grid gap-2" data-testid="pool-agent-missing">
            Para usar duas ou três impressoras e saber em qual a etiqueta saiu, abra o HorsePass pelo arquivo{' '}
            {LAUNCHER_FILE_NAME}. Ele instala o driver da Brother e reconhece as impressoras sozinho. Sem ele, a
            etiqueta sai só na impressora escolhida no Chrome. Se o Chrome perguntar se o HorsePass pode acessar outros
            apps ou dispositivos deste computador, toque em Permitir.
            <span>
              <Button variant="primary" size="sm" leftIcon={<Download aria-hidden="true" />} onClick={() => downloadWindowsLauncher()}>
                Baixar atalho para Windows
              </Button>
            </span>
          </span>
        </InlineAlert>
      ) : null}

      {pool.outdated ? (
        <InlineAlert tone="warning" title="Atalho desatualizado" className="grid">
          <span className="grid gap-2" data-testid="pool-agent-outdated">
            Baixe o atalho de novo, feche esta janela e abra pelo arquivo novo.
            <span>
              <Button variant="primary" size="sm" leftIcon={<Download aria-hidden="true" />} onClick={() => downloadWindowsLauncher()}>
                Baixar atalho para Windows
              </Button>
            </span>
          </span>
        </InlineAlert>
      ) : null}

      {pool.agent === 'ready' && pool.printers.length === 0 ? (
        <p className="text-body text-fg-muted" data-testid="pool-empty">
          Nenhuma impressora Brother QL encontrada. Ligue as impressoras pelo USB e abra o HorsePass de novo pelo atalho.
        </p>
      ) : null}

      {pool.printers.length > 0 ? (
        <>
          <p className="text-label text-fg-muted">
            Cada etiqueta vai para a impressora livre. Se uma falhar, a etiqueta sai em outra. Cole em cada impressora
            o nome que aparece aqui: o celular mostra em qual a etiqueta saiu.
          </p>
          <ul className="grid divide-y divide-line">
            {pool.printers.map((printer) => (
              <PrinterRow key={printer.name} printer={printer} printedToday={counts.get(printer.alias) ?? 0} />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
