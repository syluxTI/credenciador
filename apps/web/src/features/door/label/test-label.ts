import type { BadgeLabel } from '@credenciador/shared';
import { useState } from 'react';
import { formatTime } from '@/lib/format';
import { setLastPrint } from './label-config';
import { PoolError, poolReady, printOnThisComputer, testPrinter } from './printer-pool';

/** Etiqueta de exemplo para validar a impressora (não é ingresso: o QR não credencia ninguém e nada é registrado). */
export const TEST_LABEL: BadgeLabel = {
  ticketId: '00000000-0000-4000-8000-000000000000',
  customerId: '00000000-0000-4000-8000-000000000000',
  name: 'Teste de impressão HorsePass',
  tier: null,
  category: 'Etiqueta de teste',
  qrPayload: 'MIRANTE-TESTE-DE-IMPRESSAO',
  printCount: 0,
  lastPrintedAt: null,
};

/** Imprime a etiqueta de teste neste computador e registra o resultado (última impressão). */
export function useTestPrint(): { testing: boolean; printTest: (printerName?: string) => Promise<void> } {
  const [testing, setTesting] = useState(false);
  const printTest = async (printerName?: string) => {
    setTesting(true);
    const at = new Date().toISOString();
    try {
      const printer =
        printerName && (await poolReady())
          ? (await testPrinter(TEST_LABEL, printerName)).alias
          : await printOnThisComputer(TEST_LABEL);
      setLastPrint({ at, ok: true, message: `Etiqueta de teste enviada às ${formatTime(at)}${printer ? ` na ${printer}` : ''}` });
    } catch (error) {
      setLastPrint({
        at,
        ok: false,
        message:
          error instanceof PoolError
            ? error.message
            : 'Não foi possível enviar a etiqueta de teste. Veja "Como configurar no Windows".',
      });
    } finally {
      setTesting(false);
    }
  };
  return { testing, printTest };
}
