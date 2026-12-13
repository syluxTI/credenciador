import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Button, Switch } from '@/design-system';
import { useActiveStationName, useLastPrint, useLastRemotePrint, usePrintLabelsSetting } from './label-config';
import { PrintTargetPicker } from './PrintTargetPicker';
import { useTestPrint } from './test-label';
import { WindowsSetupSheet } from './WindowsSetupSheet';

const ON_TEXT = 'Impressão automática ligada neste computador (Chrome com --kiosk-printing aberto pelo atalho do HorsePass).';
const OFF_TEXT = 'Este aparelho não imprime etiquetas. As impressoras Brother QL ficam no computador do portão.';

/** Opção por aparelho + texto do modo + resultado da última impressão (o navegador não detecta a impressora). */
export function LabelPrinterStatus({ withSwitch = true }: { withSwitch?: boolean }) {
  const [enabled, setEnabled] = usePrintLabelsSetting();
  const last = useLastPrint();
  const lastRemote = useLastRemotePrint();
  const stationName = useActiveStationName();
  const { testing, printTest } = useTestPrint();
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <section className="grid gap-2 rounded-2xl border border-line bg-surface p-4" data-testid="label-status" aria-label="Etiqueta do crachá">
      <div className="flex items-center gap-3">
        <Printer className="size-6 shrink-0 text-fg-muted" aria-hidden="true" />
        <div className="grid flex-1 gap-0.5">
          <p className="text-title">Brother QL (fita 29 x 90 mm)</p>
          <p className="text-label text-fg-muted">Rolo 62 mm</p>
        </div>
      </div>
      {withSwitch ? (
        <Switch checked={enabled} onCheckedChange={setEnabled} label="Imprimir etiquetas neste computador" />
      ) : null}
      <p className="text-label text-fg-muted" data-testid="label-mode">
        {enabled ? ON_TEXT : OFF_TEXT}
      </p>
      {enabled && stationName ? (
        <p className="text-label text-fg-muted" data-testid="label-station">
          Este computador recebe as etiquetas dos celulares como "{stationName}".
        </p>
      ) : null}
      {enabled && lastRemote ? (
        <p className={lastRemote.ok ? 'text-label text-fg' : 'text-label text-danger-text'} data-testid="label-remote-last">
          Última etiqueta de celular: {lastRemote.message}
        </p>
      ) : null}
      {!enabled && withSwitch ? <PrintTargetPicker /> : null}
      {last ? (
        <p className={last.ok ? 'text-label text-fg' : 'text-label text-danger-text'} data-testid="label-last">
          {last.ok ? last.message : `Última impressão: ${last.message}`}
        </p>
      ) : null}
      {withSwitch && enabled ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" loading={testing} onClick={() => void printTest()}>
            Imprimir etiqueta de teste
          </Button>
          <Button size="sm" variant="ghost" className="underline" onClick={() => setHelpOpen(true)}>
            Como configurar no Windows
          </Button>
        </div>
      ) : null}
      <WindowsSetupSheet open={helpOpen} onOpenChange={setHelpOpen} />
    </section>
  );
}
