import { CheckCircle2, Download, EyeOff, Printer, PowerOff, WifiOff } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Badge, Button, EmptyState, Field, InlineAlert, Input, PageHeader, cn } from '@/design-system';
import { formatNumber, formatTime } from '@/lib/format';
import { useWakeLock } from '@/lib/use-wake-lock';
import {
  BEAT_STALE_MS,
  clearPrintDialog,
  requestBeat,
  useHostBeat,
  useHostLog,
  usePrintDialogAt,
} from '../label/host-station';
import { useActiveStationName, useLastPrint, usePrintLabelsSetting } from '../label/label-config';
import { DEFAULT_STATION_NAME } from '../label/print-station';
import { getPrinterName, savePrinterName } from '../label/station-id';
import { PrinterPoolPanel } from '../label/PrinterPoolPanel';
import { useTestPrint } from '../label/test-label';
import { downloadWindowsLauncher, LAUNCHER_FILE_NAME } from '../label/windows-launcher';
import { WindowsSetupSheet } from '../label/WindowsSetupSheet';
import { loadEntryPoint, saveEntryPoint, useEventTimeZone } from '../use-door-paths';

const MAX_LIST = 30;
const NAME_MAX = 60;

/**
 * O atalho do Windows abre um Chrome por impressora com ?impressora=<nome>&computador=<nome do computador>: guarda a
 * impressora deste Chrome e, se ainda não houver nome, usa o do computador (o mesmo nos Chromes dele = um grupo).
 */
function applyLauncherParams(search: string): void {
  const params = new URLSearchParams(search);
  const printer = params.get('impressora');
  if (printer !== null) savePrinterName(printer);
  const computer = params.get('computador')?.trim().slice(0, NAME_MAX);
  if (computer && loadEntryPoint().trim() === '') saveEntryPoint(computer);
}

type HostState = 'off' | 'hidden' | 'offline' | 'connecting' | 'ready';

function subscribeVisibility(fn: () => void): () => void {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
}
function useTabHidden(): boolean {
  return useSyncExternalStore(subscribeVisibility, () => document.hidden, () => false);
}

/** Mantém a tela ligada enquanto o host está ligado (o hook solta ao desmontar e readquire ao voltar à aba). */
function HostWakeLock() {
  useWakeLock();
  return null;
}

function useHostState(enabled: boolean): HostState {
  const hidden = useTabHidden();
  const beat = useHostBeat();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);
  if (!enabled) return 'off';
  if (hidden) return 'hidden';
  if (beat.okAt === null) return beat.failing ? 'offline' : 'connecting';
  if (beat.failing || now - beat.okAt > BEAT_STALE_MS) return 'offline';
  return 'ready';
}

const STATE_VIEW: Record<HostState, { title: string; text: string; icon: ReactNode; box: string }> = {
  ready: {
    title: 'Pronto para imprimir',
    text: 'Este computador está conectado e recebe as etiquetas dos celulares.',
    icon: <CheckCircle2 className="size-10" aria-hidden="true" />,
    box: 'border-success-text/40 bg-success-soft text-success-text',
  },
  connecting: {
    title: 'Conectando ao servidor',
    text: 'Aguarde alguns segundos.',
    icon: <Printer className="size-10" aria-hidden="true" />,
    box: 'border-line bg-surface text-fg',
  },
  offline: {
    title: 'Sem conexão com o servidor',
    text: 'Confira a internet deste computador. Enquanto isso, os celulares não conseguem mandar etiquetas para cá.',
    icon: <WifiOff className="size-10" aria-hidden="true" />,
    box: 'border-danger-text/40 bg-danger-soft text-danger-text',
  },
  hidden: {
    title: 'Esta aba está em segundo plano',
    text: 'Deixe o HorsePass na frente para imprimir.',
    icon: <EyeOff className="size-10" aria-hidden="true" />,
    box: 'border-warning-text/40 bg-warning-soft text-warning-text',
  },
  off: {
    title: 'Desligado',
    text: 'Este computador não recebe etiquetas dos celulares.',
    icon: <PowerOff className="size-10" aria-hidden="true" />,
    box: 'border-line bg-surface text-fg-muted',
  },
};

/** Computador de impressão (host): tela que fica aberta o dia todo no computador das impressoras Brother QL. */
export default function PrintHostPage() {
  const timeZone = useEventTimeZone();
  const [enabled, setEnabled] = usePrintLabelsSetting();
  const state = useHostState(enabled);
  const log = useHostLog();
  const last = useLastPrint();
  const { testing, printTest } = useTestPrint();
  const [helpOpen, setHelpOpen] = useState(false);
  const activeName = useActiveStationName();
  const { search } = useLocation();
  const [savedName, setSavedName] = useState(() => {
    applyLauncherParams(search);
    return loadEntryPoint().trim();
  });
  const [printer] = useState(getPrinterName);
  const [draft, setDraft] = useState(savedName);
  // Ligado: o nome confirmado pelo servidor (o que os celulares veem). Desligado: o que será anunciado ao ligar.
  const shownName = (enabled ? activeName : null) ?? (savedName || DEFAULT_STATION_NAME);
  const view = STATE_VIEW[state];
  const printed = log.filter((entry) => entry.ok).length;

  const dialogAt = usePrintDialogAt();

  const saveName = () => {
    const next = draft.trim().slice(0, NAME_MAX);
    saveEntryPoint(next);
    setSavedName(next);
    setDraft(next);
    requestBeat();
  };

  // Ligar exige um nome: cada computador aparece no celular com o seu ("Computador do portão" repetido confundia).
  const turnOn = () => {
    if (draft.trim() === '') return;
    if (draft.trim() !== savedName) saveName();
    setEnabled(true);
  };

  return (
    <div className="mx-auto grid max-w-3xl gap-5" data-testid="print-host-page">
      <PageHeader
        back
        title="Computador de impressão"
        description="Deixe esta tela aberta no computador ligado às impressoras de etiqueta. Os celulares mandam as etiquetas para ele."
      />
      {printer ? (
        <p className="text-body text-fg" data-testid="host-printer">
          Impressora deste Chrome: <strong>{printer}</strong>. Os outros Chromes deste computador, com o mesmo nome,
          imprimem ao mesmo tempo nas outras impressoras.
        </p>
      ) : null}
      {enabled ? <HostWakeLock /> : null}

      <section
        className={cn('flex items-center gap-4 rounded-3xl border-2 p-5', view.box)}
        data-testid="host-status"
        data-state={state}
        role="status"
        aria-live="polite"
      >
        {view.icon}
        <div className="grid gap-1">
          <p className="text-h2">{view.title}</p>
          <p className="text-body">{view.text}</p>
        </div>
      </section>

      {dialogAt ? (
        <InlineAlert tone="danger" title="A impressão pediu confirmação" className="grid">
          <span className="grid gap-2" data-testid="host-print-dialog">
            A janela de impressão apareceu às {formatTime(dialogAt, timeZone).replace(':', 'h')}: este Chrome não imprime
            sozinho. Baixe o atalho do HorsePass, feche esta janela e abra sempre pelo arquivo {LAUNCHER_FILE_NAME}: ele
            abre o Chrome que imprime direto.
            <span className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Download aria-hidden="true" />}
                onClick={() => downloadWindowsLauncher()}
              >
                Baixar atalho para Windows
              </Button>
              <Button variant="secondary" size="sm" onClick={clearPrintDialog}>
                Entendi
              </Button>
            </span>
          </span>
        </InlineAlert>
      ) : null}

      {enabled ? (
        <Button variant="secondary" size="lg" onClick={() => setEnabled(false)} data-testid="host-off">
          Desligar o host de impressão
        </Button>
      ) : (
        <form
          className="grid gap-3 rounded-2xl border border-line bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            turnOn();
          }}
        >
          <p className="text-body text-fg-muted">
            Ligando, este computador passa a imprimir sozinho as etiquetas pedidas pelos celulares. A escolha fica
            guardada neste aparelho.
          </p>
          <Field
            label="Nome deste computador"
            hint='Aparece no celular em "Imprimir em". Use um nome diferente em cada computador (ex.: Portão A) e o mesmo nome nas impressoras do mesmo computador.'
          >
            <Input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={NAME_MAX}
              autoComplete="off"
              placeholder="Portão A"
            />
          </Field>
          <Button
            type="submit"
            variant="primary"
            size="xl"
            fullWidth
            // Texto longo: quebra a linha no celular (o botão padrão não quebra e alargava a página).
            className="h-auto min-h-14 whitespace-normal py-3 text-center"
            disabled={draft.trim() === ''}
            data-testid="host-on"
          >
            Usar este computador como host de impressão
          </Button>
        </form>
      )}

      {enabled ? (
        <form
          className="grid gap-3 rounded-2xl border border-line bg-surface p-4"
          aria-label="Nome do computador"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim() !== '' && draft.trim() !== savedName) saveName();
          }}
        >
          <p className="text-label text-fg-muted">Nome que os celulares veem</p>
          <p className="text-title" data-testid="host-name">
            {shownName}
            {printer ? <span className="text-body text-fg-muted"> · {printer}</span> : null}
          </p>
          <Field label="Trocar o nome (ponto de entrada)">
            <Input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={NAME_MAX} autoComplete="off" />
          </Field>
          <Button type="submit" variant="secondary" size="md" disabled={draft.trim() === '' || draft.trim() === savedName}>
            Salvar nome
          </Button>
          <p className="text-label text-fg-muted">Vale também para o ponto de entrada do credenciamento neste aparelho.</p>
        </form>
      ) : null}

      <PrinterPoolPanel />

      <section className="grid gap-3 rounded-2xl border border-line bg-surface p-4" aria-label="Etiquetas de hoje">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-title">Etiquetas impressas hoje neste computador</p>
          <p className="text-h1 tabular-nums" data-testid="host-count">
            {formatNumber(printed)}
          </p>
        </div>
        {log.length === 0 ? (
          <EmptyState title="Nenhuma etiqueta recebida hoje" description="As etiquetas pedidas pelos celulares aparecem aqui." />
        ) : (
          <ul className="grid divide-y divide-line" data-testid="host-log">
            {log.slice(0, MAX_LIST).map((entry) => (
              <li key={entry.id} className="flex items-center gap-3 py-2" data-testid="host-log-item">
                <span className="w-12 shrink-0 text-label tabular-nums text-fg-muted">{formatTime(entry.at, timeZone)}</span>
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-body text-fg">{entry.name}</span>
                  {entry.by ? <span className="truncate text-label text-fg-muted">Pedida por {entry.by}</span> : null}
                  {entry.printer ? (
                    <span className="truncate text-label text-fg-muted" data-testid="host-log-printer">
                      {entry.printer}
                    </span>
                  ) : null}
                </span>
                <Badge tone={entry.ok ? 'success' : 'danger'}>{entry.ok ? 'Impressa' : 'Falhou'}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="md" loading={testing} onClick={() => void printTest()}>
            Imprimir etiqueta de teste
          </Button>
          <Button
            variant="secondary"
            size="md"
            leftIcon={<Download aria-hidden="true" />}
            onClick={() => downloadWindowsLauncher()}
            data-testid="host-download-launcher"
          >
            Baixar atalho para Windows
          </Button>
          <Button variant="ghost" size="md" className="underline" onClick={() => setHelpOpen(true)}>
            Como configurar no Windows
          </Button>
        </div>
        {last ? (
          <p className={last.ok ? 'text-label text-fg' : 'text-label text-danger-text'} data-testid="host-last-test">
            {last.message}
          </p>
        ) : null}
      </div>
      <WindowsSetupSheet open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  );
}
