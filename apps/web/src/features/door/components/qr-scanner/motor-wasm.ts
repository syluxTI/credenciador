/**
 * Motor WASM do leitor (ponyfill `barcode-detector` = ZXing-C++ em WebAssembly).
 * SÓ É CARREGADO SOB DEMANDA (import dinâmico em detector.ts). O .wasm é AUTO-HOSPEDADO: o sufixo `?url`
 * faz o Vite copiá-lo do pacote `zxing-wasm` para dist/assets, sem baixar de CDN.
 */
import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

let prepared: Promise<unknown> | undefined;

function prepare(): Promise<unknown> {
  prepared ??= prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
    },
    fireImmediately: true,
  });
  return prepared;
}

export async function createWasmDetector(): Promise<(source: Parameters<BarcodeDetector['detect']>[0]) => Promise<string[]>> {
  await prepare();
  const detector = new BarcodeDetector({ formats: ['qr_code'] });
  return async (source) => (await detector.detect(source)).map((code) => code.rawValue);
}
